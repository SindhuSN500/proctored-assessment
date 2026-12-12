import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import Onboarding from './pages/Onboarding.jsx';
import Assessment from './pages/Assessment.jsx';
import Done from './pages/Done.jsx';
import ReviewerList from './pages/ReviewerList.jsx';
import ReviewerSession from './pages/ReviewerSession.jsx';
import './styles/app.css';

function App() {
  return (
    <BrowserRouter>
      <header className="topbar">
        <Link to="/" className="brand">◆ Proctored Assessment</Link>
        <nav>
          <Link to="/reviewer">Reviewer</Link>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Onboarding />} />
          <Route path="/assessment" element={<Assessment />} />
          <Route path="/done" element={<Done />} />
          <Route path="/reviewer" element={<ReviewerList />} />
          <Route path="/reviewer/sessions" element={<Navigate to="/reviewer" replace />} />
          <Route path="/reviewer/sessions/:id" element={<ReviewerSession />} />
          <Route path="*" element={<p className="card">Page not found. <Link to="/">Go home</Link></p>} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')).render(<App />);
