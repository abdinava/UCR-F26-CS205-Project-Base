import { useEffect, useRef, useState } from 'react'
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth'
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore'
import { auth, db, googleProvider, isFirebaseConfigured } from '../firebase'
import { useHealthData } from '../context/HealthDataContext'

const SAVE_DELAY_MS = 1000 // wait for a pause in edits so quick changes become one write

const STATUS_TEXT = {
  loading: 'Loading from cloud…',
  saving: 'Saving…',
  saved: '☁️ Synced',
  error: '⚠️ Sync error'
}

// Signs the user in with Google and keeps their data in Firestore at users/{uid}.
// While signed in, the cloud copy is the source of truth: it is loaded on sign-in / app start,
// and every change afterwards is saved back automatically.
function CloudSync() {
  const { moodEntries, sleepEntries, activityEntries, setAllData } = useHealthData()
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')
  const readyRef = useRef(false) // true once this user's cloud data has been loaded
  const dataRef = useRef(null)
  dataRef.current = { moodEntries, sleepEntries, activityEntries }

  // React to sign-in / sign-out (Firebase remembers the user between visits)
  useEffect(() => {
    if (!isFirebaseConfigured) return
    return onAuthStateChanged(auth, async (signedInUser) => {
      readyRef.current = false
      setUser(signedInUser)
      setError('')
      if (!signedInUser) {
        setStatus('idle')
        return
      }

      setStatus('loading')
      try {
        const ref = doc(db, 'users', signedInUser.uid)
        const snapshot = await getDoc(ref)
        if (snapshot.exists()) {
          setAllData(snapshot.data())
        } else {
          // First sign-in: upload whatever is already stored on this device
          await setDoc(ref, { ...dataRef.current, lastSaved: serverTimestamp() })
        }
        readyRef.current = true
        setStatus('saved')
      } catch (err) {
        console.error('Cloud load failed:', err)
        setStatus('error')
        setError('Could not load your cloud data. Changes are only saved on this device.')
      }
    })
  }, [])

  // Save to the cloud shortly after any change
  useEffect(() => {
    if (!user || !readyRef.current) return
    const timer = setTimeout(async () => {
      setStatus('saving')
      try {
        await setDoc(doc(db, 'users', user.uid), {
          moodEntries,
          sleepEntries,
          activityEntries,
          lastSaved: serverTimestamp()
        })
        setStatus('saved')
      } catch (err) {
        console.error('Cloud save failed:', err)
        setStatus('error')
        setError('Could not save to the cloud. Your data is still saved on this device.')
      }
    }, SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [moodEntries, sleepEntries, activityEntries, user])

  const handleSignIn = async () => {
    setError('')
    try {
      await signInWithPopup(auth, googleProvider)
    } catch (err) {
      if (err.code !== 'auth/popup-closed-by-user') {
        console.error('Sign-in failed:', err)
        setError('Sign-in failed. Please allow pop-ups and try again.')
      }
    }
  }

  if (!isFirebaseConfigured) return null

  return (
    <div className="flex flex-col items-end gap-1">
      {user ? (
        <div className="flex items-center gap-3 px-4 py-2 rounded-lg bg-white shadow">
          {user.photoURL && (
            <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className="w-7 h-7 rounded-full" />
          )}
          <div className="text-sm leading-tight">
            <p className="font-medium text-gray-800">{user.displayName || user.email}</p>
            <p className="text-gray-500">{STATUS_TEXT[status] ?? ''}</p>
          </div>
          <button
            onClick={() => signOut(auth)}
            className="text-sm text-indigo-600 hover:text-indigo-700 font-medium ml-2"
          >
            Sign out
          </button>
        </div>
      ) : (
        <button
          onClick={handleSignIn}
          className="px-4 py-2 rounded-lg bg-white text-gray-800 shadow hover:bg-gray-100"
        >
          ☁️ Sign in to sync
        </button>
      )}
      {error && <p className="text-xs text-red-600 max-w-xs text-right">{error}</p>}
    </div>
  )
}

export default CloudSync
