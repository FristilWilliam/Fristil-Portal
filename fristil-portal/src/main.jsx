import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import PushBanner from './PushBanner.jsx'
import './styles.css'
createRoot(document.getElementById('root')).render(<><App /><PushBanner /></>)
