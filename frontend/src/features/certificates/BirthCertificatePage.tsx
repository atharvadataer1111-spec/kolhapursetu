import { useState, type FormEvent } from "react";
import { Baby, CheckCircle2, FileCheck } from "lucide-react";

export function BirthCertificatePage() {
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    applicantName: "Rajesh Patil",
    childName: "",
    gender: "Male",
    dob: "",
    hospitalName: "",
    fatherName: "",
    motherName: "",
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const ref = `KMC-BIRTH-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    setSubmittedRef(ref);
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="bg-white p-6 rounded-xl border border-brand-border shadow-sm">
        <h1 className="text-2xl font-bold text-brand-text flex items-center gap-2">
          <Baby className="text-brand-primary" /> Birth Certificate Application
        </h1>
        <p className="text-brand-muted text-sm mt-1">Kolhapur Municipal Corporation — Health & Vital Statistics Dept</p>
      </div>

      {submittedRef ? (
        <div className="card p-8 bg-brand-light border-brand-primary text-center space-y-4">
          <CheckCircle2 className="mx-auto text-brand-primary" size={64} />
          <h2 className="text-2xl font-bold text-brand-text">Application Submitted (Demo)</h2>
          <p className="text-brand-muted">Your birth certificate application has been successfully logged with KMC.</p>
          <div className="bg-white p-4 rounded-lg max-w-md mx-auto text-left border border-brand-border space-y-2">
            <div className="flex justify-between"><span className="text-brand-muted">Reference Number:</span> <span className="font-bold text-brand-strong">{submittedRef}</span></div>
            <div className="flex justify-between"><span className="text-brand-muted">Child Name:</span> <span className="font-bold">{formData.childName}</span></div>
            <div className="flex justify-between"><span className="text-brand-muted">Status:</span> <span className="font-bold text-orange-600">Under Verification</span></div>
          </div>
          <button onClick={() => setSubmittedRef(null)} className="btn-primary">
            Apply Another
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="card p-6 space-y-6">
          <h3 className="text-lg font-bold text-brand-text border-b border-brand-border pb-2">1. Child & Hospital Details</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-brand-text mb-1">Child's Full Name *</label>
              <input
                type="text"
                required
                value={formData.childName}
                onChange={e => setFormData({...formData, childName: e.target.value})}
                placeholder="First Middle Last"
                className="w-full p-2 border border-brand-border rounded-md focus:outline-brand-primary"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-brand-text mb-1">Gender *</label>
              <select
                value={formData.gender}
                onChange={e => setFormData({...formData, gender: e.target.value})}
                className="w-full p-2 border border-brand-border rounded-md focus:outline-brand-primary"
              >
                <option>Male</option>
                <option>Female</option>
                <option>Other</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-brand-text mb-1">Date of Birth *</label>
              <input
                type="date"
                required
                value={formData.dob}
                onChange={e => setFormData({...formData, dob: e.target.value})}
                className="w-full p-2 border border-brand-border rounded-md focus:outline-brand-primary"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-brand-text mb-1">Hospital / Place of Birth *</label>
              <input
                type="text"
                required
                value={formData.hospitalName}
                onChange={e => setFormData({...formData, hospitalName: e.target.value})}
                placeholder="e.g. CPR Hospital Kolhapur"
                className="w-full p-2 border border-brand-border rounded-md focus:outline-brand-primary"
              />
            </div>
          </div>

          <h3 className="text-lg font-bold text-brand-text border-b border-brand-border pb-2">2. Parent Details</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-brand-text mb-1">Father's Name *</label>
              <input
                type="text"
                required
                value={formData.fatherName}
                onChange={e => setFormData({...formData, fatherName: e.target.value})}
                className="w-full p-2 border border-brand-border rounded-md focus:outline-brand-primary"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-brand-text mb-1">Mother's Name *</label>
              <input
                type="text"
                required
                value={formData.motherName}
                onChange={e => setFormData({...formData, motherName: e.target.value})}
                className="w-full p-2 border border-brand-border rounded-md focus:outline-brand-primary"
              />
            </div>
          </div>

          <div className="bg-brand-light p-4 rounded-lg space-y-2">
            <h4 className="font-bold text-sm text-brand-text flex items-center gap-1">
              <FileCheck size={16} className="text-brand-primary" /> Required Documents (To be verified)
            </h4>
            <ul className="text-xs text-brand-muted list-disc pl-4 space-y-1">
              <li>Hospital Discharge Card / Birth Discharge Slip</li>
              <li>Parents' Aadhaar Card Copy</li>
              <li>Address Proof of Kolhapur</li>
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
