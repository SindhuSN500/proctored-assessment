import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Onboarding from './pages/Onboarding.jsx';
import Assessment from './pages/Assessment.jsx';
import Done from './pages/Done.jsx';
import ReviewerList from './pages/ReviewerList.jsx';
import ReviewerQuestions from './pages/ReviewerQuestions.jsx';
import QuestionEditor from './pages/QuestionEditor.jsx';
import ReviewerSession from './pages/ReviewerSession.jsx';
import './styles/app.css';

/** During a test the bar shows no links: one click would take the candidate off the assessment. */
function TopBar() {
  const { pathname } = useLocation();
  const inTest = pathname.startsWith('/assessment');
  return (
    <header className="topbar">
      {inTest ? <span className="brand">◆ Proctored Assessment</span> : <Link to="/" className="brand">◆ Proctored Assessment</Link>}
      {!inTest && (
        <nav>
          <Link to="/reviewer">Reviewer</Link>
        </nav>
      )}
    </header>
  );
}

function App() {
  return (
    <BrowserRouter>
      <TopBar />
      <main>
        <Routes>
          <Route path="/" element={<Onboarding />} />
          <Route path="/assessment" element={<Assessment />} />
          <Route path="/done" element={<Done />} />
          <Route path="/reviewer" element={<ReviewerList />} />
          <Route path="/reviewer/sessions" element={<Navigate to="/reviewer" replace />} />
          <Route path="/reviewer/sessions/:id" element={<ReviewerSession />} />
          <Route path="/reviewer/questions" element={<ReviewerQuestions />} />
          <Route path="/reviewer/questions/new" element={<QuestionEditor />} />
          <Route path="/reviewer/questions/:id" element={<QuestionEditor />} />
          <Route path="*" element={<p className="card">Page not found. <Link to="/">Go home</Link></p>} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')).render(<App />);
