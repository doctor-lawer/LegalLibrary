import React from 'react';
import ReactDOM from 'react-dom/client';

function App() {
  return (
    <main dir="rtl" style={{ fontFamily: 'Tahoma, Arial, sans-serif', padding: '2rem' }}>
      <h1>المكتبة القانونية</h1>
      <p>تم إعداد نقطة البداية بنجاح.</p>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
