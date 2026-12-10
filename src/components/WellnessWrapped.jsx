// Wellnesswrapped page, give the user a "wrapped" a summary of stats about the user covering the last 30 days of recorded data.

import { useEffect, useMemo, useState } from 'react'
import { useHealthData } from '../context/HealthDataContext'

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MOOD_LABELS = { 1: 'Very Low', 2: 'Low', 3: 'Neutral', 4: 'Good', 5: 'Excellent' }
const GRADIENTS = [
  'from-indigo-600 via-purple-600 to-pink-500',
  'from-pink-500 via-rose-500 to-orange-400',
  'from-amber-500 via-orange-500 to-red-500',
  'from-emerald-500 via-teal-500 to-cyan-600',
  'from-sky-500 via-blue-600 to-indigo-700',
  'from-violet-600 via-fuchsia-600 to-pink-600'
]



const dayKey = (value) => new Date(value).toLocaleDateString('en-US')
const monthKey = (value) => {
  const d = new Date(value)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
const monthName = (key) => {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}
const sum = (nums) => nums.reduce((a, b) => a + b, 0)
const average = (nums) => (nums.length ? sum(nums) / nums.length : null)
const maxBy = (items, fn) => (items.length ? items.reduce((a, b) => (fn(b) > fn(a) ? b : a)) : null)
const prettyDate = (value) => new Date(value).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })





function bedtimeHours(value) {
  const d = new Date(value)
  const h = d.getHours() + d.getMinutes() / 60
  return h < 12 ? h + 24 : h
}

function formatClock(hours) {
  const d = new Date()
  d.setHours(Math.floor(hours % 24), Math.round((hours % 1) * 60))
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function buildStats(moods, sleep, activities) {
  const moodsByDay = {}
  moods.forEach(e => (moodsByDay[e.date] ??= []).push(e.mood))
  const dayAverages = Object.entries(moodsByDay).map(([date, values]) => ({ date, mood: average(values) }))

  const weekdayMoods = WEEKDAY_NAMES.map((name, i) => ({
    name,
    mood: average(moods.filter(e => new Date(e.timestamp).getDay() === i).map(e => e.mood))
  })).filter(d => d.mood !== null)

  const moodCounts = [1, 2, 3, 4, 5].map(m => ({ mood: m, count: moods.filter(e => e.mood === m).length }))
  const weekendMood = average(moods.filter(e => [5, 6].includes(new Date(e.timestamp).getDay())).map(e => e.mood))
  const weekMood = average(moods.filter(e => ![5, 6].includes(new Date(e.timestamp).getDay())).map(e => e.mood))

  const totals = {}
  activities.forEach(a => {
    const t = (totals[a.activity] ??= { name: a.activity, hours: 0, enjoyment: [] })
    t.hours += a.duration
    t.enjoyment.push(a.enjoyment)
  })
  const types = Object.values(totals)
  const repeated = types.filter(t => t.enjoyment.length >= 2)

  const moodAfter = (filter) => average(sleep.filter(filter)
    .map(s => moodsByDay[dayKey(s.wakeTime)]).filter(Boolean).map(average))
  const moodAfterLong = moodAfter(s => s.duration >= 8)
  const moodAfterShort = moodAfter(s => s.duration < 8)

  return {
    moodCount: moods.length,
    moodDays: dayAverages.length,
    avgMood: average(moods.map(e => e.mood)),
    topMood: maxBy(moodCounts, c => c.count),
    bestWeekday: maxBy(weekdayMoods, d => d.mood),
    bestDay: maxBy(dayAverages, d => d.mood),
    weekendBoost: weekendMood !== null && weekMood !== null ? weekendMood - weekMood : null,
    sleepHours: sum(sleep.map(s => s.duration)),
    avgSleep: average(sleep.map(s => s.duration)),
    avgBedtime: average(sleep.map(s => bedtimeHours(s.bedtime))),
    longestSleep: maxBy(sleep, s => s.duration),
    goodNights: sleep.filter(s => s.duration >= 7).length,
    nights: sleep.length,
    activeHours: sum(activities.map(a => a.duration)),
    sessions: activities.length,
    topActivities: [...types].sort((a, b) => b.hours - a.hours).slice(0, 3),
    favorite: maxBy(repeated.length ? repeated : types, t => average(t.enjoyment)),
    biggestSession: maxBy(activities, a => a.duration),
    moodAfterLong,
    moodAfterShort
  }
}

function pickPersona(s) {
  const weeks = s.moodDays / 7 || 1
  if (s.avgSleep >= 8) return ['The Sleep Champion', '🛌', 'You protect your rest, and it shows. Your nights are long and steady.']
  if (s.weekendBoost >= 0.8) return ['The Weekend Warrior', '🎉', `Your mood jumps ${s.weekendBoost.toFixed(1)} points on Fridays and Saturdays. You live for the weekend!`]
  if (s.activeHours / weeks >= 10) return ['The Go-Getter', '⚡', 'You spent over 10 hours a week being active. You never sit still!']
  if (s.avgBedtime >= 24.5) return ['The Night Owl', '🦉', 'Your best ideas probably come after midnight. Sleep happens late around here.']
  if (s.avgMood >= 4) return ['The Sunshine', '☀️', 'Good vibes all month long. Your average mood stayed bright.']
  return ['The Steady One', '🌊', 'Ups and downs, but you kept showing up and checking in. Consistency is a superpower.']
}

function buildSlides(s, month) {
  const slides = [{
    content: (
      <>
        <p className="text-xl text-white/80">Your</p>
        <p className="text-5xl md:text-6xl font-extrabold my-3">{monthName(month)}</p>
        <p className="text-3xl font-bold">Wellness Wrapped</p>
        <p className="text-white/80 mt-6">Let's look back at your month →</p>
      </>
    )
  }]

  if (s.moodCount) {
    slides.push({
      content: (
        <>
          <p className="text-xl text-white/80">You checked in on your mood</p>
          <p className="text-8xl font-extrabold my-4">{s.moodCount}</p>
          <p className="text-2xl font-bold">times</p>
          <p className="text-white/80 mt-4">That's about {(s.moodCount / s.moodDays).toFixed(1)} check-ins on each day you logged</p>
        </>
      )
    }, {
      content: (
        <>
          <p className="text-xl text-white/80">Your average mood was</p>
          <p className="text-8xl font-extrabold my-4">{s.avgMood.toFixed(1)}<span className="text-4xl">/5</span></p>
          <p className="text-2xl">
            Most often you felt <strong>{MOOD_LABELS[s.topMood.mood]}</strong> ({s.topMood.count} times)
          </p>
        </>
      )
    }, {
      content: (
        <>
          <p className="text-xl text-white/80">Your happiest day of the week</p>
          <p className="text-6xl md:text-7xl font-extrabold my-4">{s.bestWeekday.name} 😄</p>
          <p className="text-2xl">
            And your best day of the month: <strong>{prettyDate(s.bestDay.date)}</strong>
          </p>
          <p className="text-white/80 mt-2">with an average mood of {s.bestDay.mood.toFixed(1)}</p>
        </>
      )
    })
  }

  if (s.nights) {
    slides.push({
      content: (
        <>
          <p className="text-xl text-white/80">This month you slept</p>
          <p className="text-8xl font-extrabold my-4">{Math.round(s.sleepHours)}</p>
          <p className="text-2xl font-bold">hours 😴</p>
          <p className="text-white/80 mt-4">
            That's {(s.sleepHours / 24).toFixed(1)} full days asleep, about {s.avgSleep.toFixed(1)} hrs a night
          </p>
        </>
      )
    }, {
      content: (
        <>
          <p className="text-xl text-white/80">You usually fell asleep around</p>
          <p className="text-7xl font-extrabold my-4">{formatClock(s.avgBedtime)}</p>
          <p className="text-2xl">
            Longest sleep: <strong>{s.longestSleep.duration} hrs</strong> (woke up {prettyDate(s.longestSleep.wakeTime)})
          </p>
          <p className="text-white/80 mt-2">{s.goodNights} of {s.nights} nights hit 7+ hours</p>
        </>
      )
    })
  }

  if (s.sessions) {
    slides.push({
      content: (
        <>
          <p className="text-xl text-white/80">You spent</p>
          <p className="text-8xl font-extrabold my-4">{Math.round(s.activeHours)}</p>
          <p className="text-2xl font-bold">hours being active 🏃</p>
          <p className="text-white/80 mt-4">across {s.sessions} sessions</p>
        </>
      )
    }, {
      content: (
        <>
          <p className="text-xl text-white/80 mb-6">Your top activities</p>
          <ol className="space-y-4 text-left inline-block">
            {s.topActivities.map((a, i) => (
              <li key={a.name} className="flex items-baseline gap-4">
                <span className="text-5xl font-extrabold w-10">{i + 1}</span>
                <span>
                  <span className="text-3xl font-bold block">{a.name}</span>
                  <span className="text-white/80">{a.hours.toFixed(1)} hrs · {a.enjoyment.length} sessions</span>
                </span>
              </li>
            ))}
          </ol>
        </>
      )
    }, {
      content: (
        <>
          <p className="text-xl text-white/80">Your biggest adventure</p>
          <p className="text-6xl font-extrabold my-4">{s.biggestSession.activity}</p>
          <p className="text-2xl">
            <strong>{s.biggestSession.duration} hrs</strong> on {prettyDate(s.biggestSession.date)}
          </p>
          {s.biggestSession.notes && <p className="text-white/80 italic mt-2">"{s.biggestSession.notes}"</p>}
          <p className="text-xl mt-8">
            Most enjoyed: <strong>{s.favorite.name}</strong> ({average(s.favorite.enjoyment).toFixed(1)}/5)
          </p>
        </>
      )
    })
  }

  if (s.moodAfterLong !== null && s.moodAfterShort !== null) {
    const better = s.moodAfterLong > s.moodAfterShort
    slides.push({
      content: (
        <>
          <p className="text-xl text-white/80">The sleep-mood connection</p>
          <p className="text-5xl font-extrabold my-4">{better ? 'Sleep pays off 💤' : 'Plot twist 🤔'}</p>
          <div className="flex justify-center gap-10 my-6">
            <div>
              <p className="text-6xl font-extrabold">{s.moodAfterLong.toFixed(1)}</p>
              <p className="text-white/80">mood after 8+ hrs</p>
            </div>
            <div>
              <p className="text-6xl font-extrabold">{s.moodAfterShort.toFixed(1)}</p>
              <p className="text-white/80">mood after less</p>
            </div>
          </div>
          <p className="text-xl">
            {better ? 'A full night of sleep really lifted your next day.' : 'Extra sleep didn\'t boost your mood this month.'}
          </p>
        </>
      )
    })
  }

  const [persona, icon, description] = pickPersona(s)
  slides.push({
    content: (
      <>
        <p className="text-xl text-white/80">Your wellness personality</p>
        <p className="text-7xl my-3">{icon}</p>
        <p className="text-5xl font-extrabold">{persona}</p>
        <p className="text-xl mt-4 max-w-xl mx-auto">{description}</p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-8 max-w-2xl mx-auto">
          {[
            ['Mood check-ins', s.moodCount],
            ['Avg mood', s.avgMood?.toFixed(1) ?? '—'],
            ['Hours slept', Math.round(s.sleepHours)],
            ['Active hours', Math.round(s.activeHours)]
          ].map(([label, value]) => (
            <div key={label} className="bg-white/20 rounded-lg p-3">
              <p className="text-3xl font-bold">{value}</p>
              <p className="text-sm text-white/80">{label}</p>
            </div>
          ))}
        </div>
      </>
    )
  })

  return slides
}

function WellnessWrapped() {
  const { moodEntries, sleepEntries, activityEntries } = useHealthData()
  const [selectedMonth, setSelectedMonth] = useState(null)
  const [index, setIndex] = useState(0)

  const months = useMemo(() => [...new Set([
    ...moodEntries.map(e => monthKey(e.timestamp)),
    ...sleepEntries.map(s => monthKey(s.wakeTime)),
    ...activityEntries.map(a => monthKey(a.date))
  ])].sort().reverse(), [moodEntries, sleepEntries, activityEntries])

  const month = selectedMonth ?? months[0]

  const slides = useMemo(() => {
    if (!month) return []
    const stats = buildStats(
      moodEntries.filter(e => monthKey(e.timestamp) === month),
      sleepEntries.filter(s => monthKey(s.wakeTime) === month),
      activityEntries.filter(a => monthKey(a.date) === month)
    )
    return buildSlides(stats, month)
  }, [month, moodEntries, sleepEntries, activityEntries])

  const last = slides.length - 1
  const current = Math.min(index, last) 
  const go = (i) => setIndex(Math.max(0, Math.min(last, i)))

  useEffect(() => {
    const onKey = (e) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return 
      if (e.key === 'ArrowRight') setIndex(i => Math.min(last, i + 1))
      if (e.key === 'ArrowLeft') setIndex(i => Math.max(0, i - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [last])

  if (!months.length) {
    return (
      <div className="bg-white rounded-lg shadow-lg p-6">
        <h2 className="text-2xl font-semibold text-gray-800 mb-2">Wellness Wrapped</h2>
        <p className="text-gray-600">Log some moods, sleep, or activities to get your monthly recap!</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold text-gray-800">Wellness Wrapped</h2>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          Month
          <select
            value={month}
            onChange={(e) => { setSelectedMonth(e.target.value); setIndex(0) }}
            className="border border-gray-300 rounded-lg px-3 py-2"
          >
            {months.map(m => <option key={m} value={m}>{monthName(m)}</option>)}
          </select>
        </label>
      </div>

      <div className={`relative rounded-2xl shadow-xl text-white bg-gradient-to-br ${GRADIENTS[current % GRADIENTS.length]} p-6 md:p-10 min-h-[520px] flex flex-col`}>
        <div className="flex gap-1.5 mb-6">
          {slides.map((_, i) => (
            <button
              key={i}
              onClick={() => go(i)}
              aria-label={`Go to slide ${i + 1}`}
              className={`h-1.5 flex-1 rounded-full ${i <= current ? 'bg-white/95' : 'bg-white/30'}`}
            />
          ))}
        </div>

        <div key={`${month}-${current}`} className="wrapped-slide flex-1 flex flex-col items-center justify-center text-center">
          {slides[current].content}
        </div>

        <div className="flex items-center justify-between mt-6">
          <button
            onClick={() => go(current - 1)}
            disabled={current === 0}
            className="px-4 py-2 rounded-full bg-white/20 hover:bg-white/30 disabled:opacity-0 font-medium"
          >
            ← Back
          </button>
          <span className="text-white/80 text-sm">{current + 1} / {slides.length}</span>
          <button
            onClick={() => (current === last ? go(0) : go(current + 1))}
            className="px-4 py-2 rounded-full bg-white/95 text-purple-700 font-semibold hover:bg-white/80"
          >
            {current === last ? 'Replay ↺' : 'Next →'}
          </button>
        </div>
      </div>
      <p className="text-xs text-gray-500 text-center">Tip: use the ← → arrow keys to move between slides</p>
    </div>
  )
}

export default WellnessWrapped
