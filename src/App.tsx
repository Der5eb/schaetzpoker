import { lazy, Suspense } from 'react'
import { createHashRouter, Navigate, Route, RouterProvider, Routes } from 'react-router-dom'
import { ChipMark } from './components/ChipMark'
import { RequireAuth } from './components/RequireAuth'
import { AuthProvider } from './lib/auth'
import { supabase } from './lib/supabase'
import { SetupMissing } from './pages/SetupMissing'

// Jede Seite wird erst geladen, wenn sie gebraucht wird – so lädt z. B. der TV
// nicht den Frage-Editor oder die Bibliothek mit.
const Categories = lazy(() => import('./pages/Categories').then((m) => ({ default: m.Categories })))
const GameMaster = lazy(() => import('./pages/GameMaster').then((m) => ({ default: m.GameMaster })))
const GameSetup = lazy(() => import('./pages/GameSetup').then((m) => ({ default: m.GameSetup })))
const Home = lazy(() => import('./pages/Home').then((m) => ({ default: m.Home })))
const Library = lazy(() => import('./pages/Library').then((m) => ({ default: m.Library })))
const Login = lazy(() => import('./pages/Login').then((m) => ({ default: m.Login })))
const Password = lazy(() => import('./pages/Password').then((m) => ({ default: m.Password })))
const QuestionEditor = lazy(() => import('./pages/QuestionEditor').then((m) => ({ default: m.QuestionEditor })))
const Rules = lazy(() => import('./pages/Rules').then((m) => ({ default: m.Rules })))
const Tv = lazy(() => import('./pages/Tv').then((m) => ({ default: m.Tv })))

/** Kurz sichtbar, während eine Seite nachlädt (meist nur beim allerersten Öffnen) */
function PageLoading() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <ChipMark className="size-12 animate-spin [animation-duration:2.4s]" />
    </div>
  )
}

function Pages() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<RequireAuth><Home /></RequireAuth>} />
        {/* key: neue und bestehende Fragen nutzen getrennte Formular-Instanzen */}
        <Route path="/erfassen" element={<RequireAuth><QuestionEditor key="neu" /></RequireAuth>} />
        <Route path="/frage/:id" element={<RequireAuth><QuestionEditor key="bearbeiten" /></RequireAuth>} />
        <Route path="/bibliothek" element={<RequireAuth><Library /></RequireAuth>} />
        <Route path="/kategorien" element={<RequireAuth><Categories /></RequireAuth>} />
        <Route path="/passwort" element={<RequireAuth><Password /></RequireAuth>} />
        <Route path="/spiel" element={<RequireAuth><GameSetup /></RequireAuth>} />
        <Route path="/leitung/:id" element={<RequireAuth><GameMaster /></RequireAuth>} />
        {/* Der TV braucht kein Login: Er bekommt Inhalte live von der Spielleitung. */}
        <Route path="/tv" element={<Tv />} />
        {/* Regeln auch ohne Login – zum Weitergeben an Mitspieler */}
        <Route path="/regeln" element={<Rules />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}

// Hash-Adressen, damit Unterseiten auf GitHub Pages auch beim Neuladen funktionieren.
const router = createHashRouter([{ path: '*', element: <Pages /> }])

export default function App() {
  if (!supabase) return <SetupMissing />

  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  )
}
