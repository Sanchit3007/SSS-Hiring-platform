import React from 'react';
import { Monitor } from 'lucide-react';

export default function DesktopRequired() {
  return (
    <main className="container py-5" aria-labelledby="desktop-required-title">
      <div className="col-md-8 col-lg-6 mx-auto card custom-card p-4 p-md-5">
        <Monitor className="text-primary mb-3" size={28} aria-hidden="true" />
        <h1 id="desktop-required-title" className="h4 fw-bold">Use a computer to continue</h1>
        <p className="text-body-secondary mb-0">Please open the hiring portal on a laptop or desktop computer.</p>
      </div>
    </main>
  );
}
