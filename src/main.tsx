import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import './robi.css';

class RootErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="tpf-screen flex flex-col items-center justify-center bg-[#72001D] p-6 text-center text-[#FDFDFD]">
          <h1 className="tpf-display text-2xl">بازی گیر کرد!</h1>
          <p className="mt-2 text-sm text-[#E4CBD2]">صفحه رو از نو باز کن تا برگردیم به کارخونه.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-full bg-[#FDFDFD] px-6 py-2.5 text-sm font-extrabold text-[#72001D]"
          >
            باز کردن دوباره
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>,
);
