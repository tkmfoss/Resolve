import { HashRouter, Route, Routes } from 'react-router-dom'
import { useReminder } from './hooks/useReminder'
import { Layout } from './components/Layout'
import { Dashboard } from './features/dashboard/Dashboard'
import { HabitsPage } from './features/habits/HabitsPage'
import { ResolutionDetail } from './features/resolutions/ResolutionDetail'
import { ResolutionsPage } from './features/resolutions/ResolutionsPage'
import { CoachPage } from './features/coach/CoachPage'
import { InsightsPage } from './features/insights/InsightsPage'
import { ReviewsPage } from './features/reviews/ReviewsPage'
import { SettingsPage } from './features/settings/SettingsPage'
import { PlannerPage } from './features/planner/PlannerPage'
import { RecycleBinPage } from './features/resolutions/RecycleBinPage'

export default function App() {
  useReminder()
  return <HashRouter><Routes><Route element={<Layout />}><Route index element={<Dashboard />} /><Route path="resolutions" element={<ResolutionsPage />} /><Route path="resolutions/new" element={<ResolutionsPage />} /><Route path="resolutions/:id/edit" element={<ResolutionsPage />} /><Route path="resolutions/:id" element={<ResolutionDetail />} /><Route path="habits" element={<HabitsPage />} /><Route path="coach" element={<CoachPage />} /><Route path="insights" element={<InsightsPage />} /><Route path="reviews" element={<ReviewsPage />} /><Route path="settings" element={<SettingsPage />} /><Route path="planner" element={<PlannerPage />} /><Route path="recycle-bin" element={<RecycleBinPage />} /></Route></Routes></HashRouter>
}
