import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import Maker from './Maker.tsx'

createRoot(document.getElementById('root')!).render(<StrictMode>{new URLSearchParams(location.search).get('view') === 'maker' ? <Maker /> : <App />}</StrictMode>)
