import { useMemo, useState } from 'react'
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine
} from 'recharts'
import { useHealthData } from '../context/HealthDataContext'
import mood1 from '../assets/moods/mood-1.png'
import mood2 from '../assets/moods/mood-2.png'
import mood3 from '../assets/moods/mood-3.png'
import mood4 from '../assets/moods/mood-4.png'
import mood5 from '../assets/moods/mood-5.png'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MOOD_LABELS = { 1: 'Very Low', 2: 'Low', 3: 'Neutral', 4: 'Good', 5: 'Excellent' }
const MOOD_IMAGES = { 1: mood1, 2: mood2, 3: mood3, 4: mood4, 5: mood5 }
const MIN_DAYS = 10
const RIDGE = 1 // shrinks each effect toward 0 so a few unusual days can't dominate the model

const dayKey = (value) => new Date(value).toLocaleDateString('en-US')
const average = (nums) => (nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null)
const clampMood = (m) => Math.min(5, Math.max(1, m))
const signed = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}`

// Solves A·x = b with Gaussian elimination (partial pivoting)
function solve(A, b) {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r
    ;[M[col], M[pivot]] = [M[pivot], M[col]]
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const f = M[r][col] / M[col][col]
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c]
    }
  }
  return M.map((row, i) => row[n] / row[i])
}

// Ridge regression: minimizes squared error + RIDGE·(coefficients²), intercept (column 0) not penalized
function fitRidge(X, y) {
  const k = X[0].length
  const XtX = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) =>
    X.reduce((s, row) => s + row[i] * row[j], 0) + (i === j && i > 0 ? RIDGE : 0)))
  const Xty = Array.from({ length: k }, (_, i) => X.reduce((s, row, r) => s + row[i] * y[r], 0))
  return solve(XtX, Xty)
}

function MoodForecast() {
  const { moodEntries, sleepEntries, activityEntries } = useHealthData()
  const [dayOffset, setDayOffset] = useState(1)
  const [plannedSleep, setPlannedSleep] = useState(null) // null = use your typical sleep for that day
  const [plannedActive, setPlannedActive] = useState(null) // null = use your typical habit for that day

  const model = useMemo(() => {
    const moodsByDay = {}
    moodEntries.forEach(e => (moodsByDay[e.date] ??= []).push(e.mood))
    const sleepByWakeDay = {}
    sleepEntries.forEach(s => (sleepByWakeDay[dayKey(s.wakeTime)] ??= []).push(s.duration))
    const activeDays = new Set(activityEntries.map(a => dayKey(a.date)))

    // One training row per day that has both a mood and the sleep from the night before
    const days = Object.keys(moodsByDay)
      .filter(d => sleepByWakeDay[d])
      .map(d => ({
        weekday: new Date(d).getDay(),
        sleep: average(sleepByWakeDay[d]),
        active: activeDays.has(d),
        mood: average(moodsByDay[d])
      }))

    if (days.length < MIN_DAYS) return { ready: false, needed: MIN_DAYS - days.length }

    // Only learn an activity effect if there are enough active AND rest days to compare
    const activeCount = days.filter(d => d.active).length
    const useActive = activeCount >= 3 && days.length - activeCount >= 3

    const features = (sleep, active, weekday) => [
      1,
      sleep,
      ...(useActive ? [active ? 1 : 0] : []),
      ...WEEKDAYS.map((_, i) => (i === weekday ? 1 : 0))
    ]
    const coef = fitRidge(days.map(d => features(d.sleep, d.active, d.weekday)), days.map(d => d.mood))
    const predict = (sleep, active, weekday) =>
      clampMood(features(sleep, active, weekday).reduce((s, x, i) => s + x * coef[i], 0))

    const avgSleep = average(sleepEntries.map(s => s.duration))
    const typicalSleep = WEEKDAYS.map((_, i) =>
      average(days.filter(d => d.weekday === i).map(d => d.sleep)) ?? avgSleep)
    const typicalActive = WEEKDAYS.map((_, i) =>
      (average(days.filter(d => d.weekday === i).map(d => (d.active ? 1 : 0))) ?? 0) >= 0.5)
    const weekdayEffects = WEEKDAYS.map((label, i) => ({ label, value: coef[coef.length - 7 + i] }))

    return {
      ready: true,
      predict,
      trainingDays: days.length,
      error: average(days.map(d => Math.abs(predict(d.sleep, d.active, d.weekday) - d.mood))),
      sleepEffect: coef[1],
      activeEffect: useActive ? coef[2] : null,
      bestDay: weekdayEffects.reduce((a, b) => (b.value > a.value ? b : a)),
      worstDay: weekdayEffects.reduce((a, b) => (b.value < a.value ? b : a)),
      typicalSleep,
      typicalActive,
      useActive
    }
  }, [moodEntries, sleepEntries, activityEntries])

  if (!model.ready) {
    return (
      <div className="bg-white rounded-lg shadow-lg p-6">
        <h2 className="text-2xl font-semibold text-gray-800 mb-2">🔮 Mood Forecast</h2>
        <p className="text-gray-600">
          The forecast learns from days where you logged both your mood and the sleep from the night before.
          Log {model.needed} more day{model.needed === 1 ? '' : 's'} like that to unlock it.
        </p>
      </div>
    )
  }

  const upcoming = Array.from({ length: 7 }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() + i + 1)
    return d
  })
  const target = upcoming[dayOffset - 1]
  const weekday = target.getDay()
  const sleep = plannedSleep ?? Math.round(model.typicalSleep[weekday] * 2) / 2
  const active = plannedActive ?? model.typicalActive[weekday]
  const prediction = model.predict(sleep, active, weekday)
  const rounded = Math.round(prediction)
  const withEightHours = model.predict(8, active, weekday)

  const weekForecast = upcoming.map(d => ({
    label: `${WEEKDAYS[d.getDay()]} ${d.getMonth() + 1}/${d.getDate()}`,
    mood: Number(model.predict(model.typicalSleep[d.getDay()], model.typicalActive[d.getDay()], d.getDay()).toFixed(2))
  }))
  const sleepCurve = Array.from({ length: 17 }, (_, i) => 3 + i * 0.5).map(h => ({
    hours: h,
    mood: Number(model.predict(h, active, weekday).toFixed(2))
  }))

  const selectDay = (offset) => {
    setDayOffset(offset)
    setPlannedSleep(null)
    setPlannedActive(null)
  }

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-lg shadow-lg p-6">
        <h2 className="text-2xl font-semibold text-gray-800">🔮 Mood Forecast</h2>
        <p className="text-sm text-gray-600 mt-1">
          Predicts your mood from your own patterns: day of the week, sleep the night before
          {model.useActive ? ', and whether you do an activity' : ''}. Change the plan to see what-if scenarios.
        </p>

        <div className="flex flex-wrap gap-2 mt-4">
          {upcoming.map((d, i) => (
            <button
              key={i}
              onClick={() => selectDay(i + 1)}
              className={`px-3 py-2 rounded-lg text-sm font-medium ${
                dayOffset === i + 1 ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {i === 0 ? 'Tomorrow' : WEEKDAYS[d.getDay()]} {d.getMonth() + 1}/{d.getDate()}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
          <div className="space-y-5">
            <div>
              <label htmlFor="plannedSleep" className="block text-sm font-medium text-gray-700 mb-1">
                Planned sleep the night before: <strong>{sleep} hrs</strong>
              </label>
              <input
                id="plannedSleep"
                type="range"
                min="3"
                max="11"
                step="0.5"
                value={sleep}
                onChange={(e) => setPlannedSleep(Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
              <p className="text-xs text-gray-500">
                Your typical {WEEKDAYS[weekday]}: {model.typicalSleep[weekday].toFixed(1)} hrs
              </p>
            </div>

            {model.useActive && (
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setPlannedActive(e.target.checked)}
                  className="h-4 w-4 accent-indigo-600"
                />
                I plan to do an activity that day
              </label>
            )}

            <button
              onClick={() => selectDay(dayOffset)}
              className="text-sm text-indigo-600 hover:text-indigo-700 font-medium"
            >
              Reset to my usual habits
            </button>
          </div>

          <div className="bg-indigo-50 rounded-lg p-6 text-center">
            <p className="text-sm text-gray-600">
              Predicted mood for {target.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
            </p>
            <img
              src={MOOD_IMAGES[rounded]}
              alt={MOOD_LABELS[rounded]}
              className="w-24 h-24 object-contain mx-auto my-2"
            />
            <p className="text-3xl font-bold text-indigo-700">{prediction.toFixed(1)} / 5</p>
            <p className="text-lg text-gray-700">{MOOD_LABELS[rounded]}</p>
            {sleep < 8 && withEightHours - prediction >= 0.1 && (
              <p className="text-sm text-gray-600 mt-3">
                💡 Getting 8 hrs of sleep would raise this to <strong>{withEightHours.toFixed(1)}</strong>
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-lg shadow-lg p-6">
          <h3 className="text-xl font-semibold text-gray-800">Next 7 days</h3>
          <p className="text-sm text-gray-600 mt-1">If you keep your usual sleep and activity habits</p>
          <ResponsiveContainer width="100%" height={250} className="mt-4">
            <BarChart data={weekForecast}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" interval={0} tick={{ fontSize: 12 }} />
              <YAxis domain={[0, 5]} ticks={[0, 1, 2, 3, 4, 5]} />
              <Tooltip />
              <Bar dataKey="mood" fill="#8b5cf6" name="Predicted mood" />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-white rounded-lg shadow-lg p-6">
          <h3 className="text-xl font-semibold text-gray-800">Sleep vs predicted mood</h3>
          <p className="text-sm text-gray-600 mt-1">For {WEEKDAYS[weekday]} {target.getMonth() + 1}/{target.getDate()}; the dashed line is your plan</p>
          <ResponsiveContainer width="100%" height={250} className="mt-4">
            <LineChart data={sleepCurve}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="hours" type="number" domain={[3, 11]} ticks={[3, 5, 7, 9, 11]} unit=" h" />
              <YAxis domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} />
              <Tooltip />
              <ReferenceLine x={sleep} stroke="#f59e0b" strokeDasharray="4 4" />
              <Line type="monotone" dataKey="mood" stroke="#6366f1" strokeWidth={2} dot={false} name="Predicted mood" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow-lg p-6">
        <h3 className="text-xl font-semibold text-gray-800">What drives your mood</h3>
        <p className="text-sm text-gray-600 mt-1">What the model learned from your data</p>
        <ul className="mt-4 space-y-2 text-gray-700">
          <li>😴 Each extra hour of sleep changes your mood by <strong>{signed(model.sleepEffect)}</strong></li>
          {model.useActive && (
            <li>🏃 Doing an activity changes your mood by <strong>{signed(model.activeEffect)}</strong></li>
          )}
          <li>📅 Best day: <strong>{model.bestDay.label}</strong> ({signed(model.bestDay.value)} vs a typical day)</li>
          <li>📅 Toughest day: <strong>{model.worstDay.label}</strong> ({signed(model.worstDay.value)} vs a typical day)</li>
        </ul>
        <p className="text-xs text-gray-500 mt-4">
          Trained on {model.trainingDays} days · past predictions were off by about ±{model.error.toFixed(1)} on average.
          Forecasts are estimates from your own patterns, not medical advice.
        </p>
      </div>
    </div>
  )
}

export default MoodForecast
