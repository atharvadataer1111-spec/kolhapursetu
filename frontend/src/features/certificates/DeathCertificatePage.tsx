import { useState, type FormEvent } from "react";
import { HeartPulse, CheckCircle2, FileCheck } from "lucide-react";

export function DeathCertificatePage() {
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    applicantName: "Rajesh Patil",
    deceasedName: "",
    age: "",
    gender: "Male",
    dod: "",
    placeOfDeath: "",
    cause: "",
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const ref = `KMC-DEATH-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    setSubmittedRef(ref);
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="bg-white p-6 rounded-xl border border-brand-border shadow-sm">
        <h1 className="text-2xl font-bold text-brand-text flex items-center gap-2">
          <HeartPulse className="text-brand-primary" /> Death Certificate Application
        </h1>
        <p className="text-brand-muted text-sm mt-1">Kolhapur Municipal Corporation — Vital Records Section</p>
      </div>

      {submittedRef ? (
        <div className="card p-8 bg-brand-light border-brand-primary text-center space-y-4">
          <CheckCircle2 className="mx-auto text-brand-primary" size={64} />
          <h2 className="text-2xl font-bold text-brand-text">Application Submitted (Demo)</h2>
          <div className="bg-white p-4 rounded-lg max-w-md mx-auto text-left border border-brand-border space-y-2">
            <div className="flex justify-between"><span className="text-brand-muted">Reference Number:</span> <span className="font-bold text-brand-strong">{submittedRef}</span></div>
            <div className="flex justify-between"><span className="text-brand-muted">Deceased Name:</span> <span className="font-bold">{formData.deceasedName}</span></div>
          </div>
          <button onClick={() => setSubmittedRef(null)} className="btn-primary">
            Apply Another
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="card p-6 space-y-6">
          <h3 className="text-lg font-bold text-brand-text border-b border-brand-border pb-2">Deceased Person Details</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-brand-text mb-1">Deceased Full Name *</label>
              <input
                type="text"
                required
                value={formData.deceasedName}
                onChange={e => setFormData({...formData, deceasedName: e.target.value})}
                className="w-full p-2 border border-brand-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-brand-text mb-1">Age *</label>
              <input
                type="number"
                required
                value={formData.age}
                onChange={e => setFormData({...formData, age: e.target.value})}
                className="w-full p-2 border border-brand-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-brand-text mb-1">Date of Death *</label>
              <input
                type="date"
                required
                value={formData.dod}
                onChange={e => setFormData({...formData, dod: e.target.value})}
                className="w-full p-2 border border-brand-border rounded-md"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-brand-text mb-1">Place of Death *</label>
              <input
                type="text"
                required
                value={formData.placeOfDeath}
                onChange={e => setFormData({...formData, placeOfDeath: e.target.value})}
                placeholder="Hospital or Residence address"
                className="w-full p-2 border border-brand-border rounded-md"
              />
            </div>
          </div>

          <div className="bg-brand-light p-4 rounded-lg space-y-2">
            <h4 className="font-bold text-sm text-brand-text flex items-center gap-1">
              <FileCheck size={16} className="text-brand-primary" /> Required Documents
            </h4>
            <ul className="text-xs text-brand-muted list-disc pl-4 space-y-1">
              <li>Medical Certificate of Cause of Death (Form 4/4A)</li>
              <li>Cremation / Burial Certificate</li>
            </ul>
          </div>

          <button type="submit" className="btn-primary w-full py-3 font-semibold">
            Submit Application (Demo)
          </button>
        </form>
      )}
    </div>
  );
}
