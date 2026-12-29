import React from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'
import { UploadTest } from './UploadTest.jsx'
const logo = '/brands-in-house.webp'

createRoot(document.getElementById('root')).render(
  <>
    <header className="topbar" style={{ background: '#291416', color: '#fff5eb' }}>
      <img src={logo} width="150" alt="Brands in House" />
      <span>CRM</span>
    </header>
    <main className="content" style={{ maxWidth: 1024 }}>
      <div className="page-head">
        <div><h1>Project handoff</h1><p>Sample project · Video editing</p></div>
      </div>
      <UploadTest />
    </main>
  </>
)
