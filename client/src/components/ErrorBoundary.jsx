import { Component } from 'react';

/** Keeps one bad item (e.g. an unexpected event shape) from blanking the whole page. */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) return this.props.fallback ?? <span className="fallback">⚠ Could not display this item</span>;
    return this.props.children;
  }
}
