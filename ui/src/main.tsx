import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import Landing from './Landing.tsx'
import Maker from './Maker.tsx'

// "/" is the landing page; a QR link (?serial=) or ?view=app is the technician app; ?view=maker is the partner portal.
const q = new URLSearchParams(location.search)
const Page = q.get('view') === 'maker' ? Maker : q.get('view') === 'app' || q.has('serial') ? App : Landing
createRoot(document.getElementById('root')!).render(<StrictMode><Page /></StrictMode>)
