import { NavLink } from 'react-router-dom';

/** Tabs between the reviewer's two areas. */
export default function ReviewerNav() {
  return (
    <nav className="reviewer-nav" aria-label="Reviewer">
      <NavLink to="/reviewer" end className={({ isActive }) => (isActive ? 'pill active' : 'pill')}>Attempts</NavLink>
      <NavLink to="/reviewer/questions" className={({ isActive }) => (isActive ? 'pill active' : 'pill')} data-testid="nav-questions">Questions</NavLink>
    </nav>
  );
}
