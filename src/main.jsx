import React from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { MotionConfig } from 'motion/react'
import '@fontsource-variable/inter'
import './styles.css'
import { App } from './ui/App.jsx'

createRoot(document.getElementById('root')).render(
  <HashRouter>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </HashRouter>,
)
