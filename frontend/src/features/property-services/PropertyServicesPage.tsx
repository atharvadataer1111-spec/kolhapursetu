import { useState, type FormEvent } from "react";
import { FileText, CheckCircle2, FileCheck } from "lucide-react";

export function PropertyServicesPage() {
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    ownerName: "Rajesh Patil",
    propertyAddress: "",
    serviceType: "Self-Assessment Update",
    plotArea: "",
    assessmentYear: "2026-2027",
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const ref = `KMC-PROP-SRV-${Math.floor(1000 + Math.random() * 9000)}`;
    setSubmittedRef(ref);
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div className="bg-white p-6 rounded-xl border border-brand-border shadow-sm">
        <h1 className="text-2xl font-bold text-brand-text flex items-center gap-2">
          <FileText className="text-brand-primary" /> Property Services & Self-Assessment
        </h1>
        <p className="text-brand-muted text-sm mt-1">Kolhapur Municipal Corporation — Tax & Property Registration Wing</p>
      </div>

      {submittedRef ? (
        <div className="card p-8 bg-brand-light border-brand-primary text-center space-y-4">
          <CheckCircle2 className="mx-auto text-brand-primary" size={64} />
          <h2 className="text-2xl font-bold text-brand-text">Service Request Submitted (Demo)</h2>
          <div className="bg-white p-4 rounded-lg max-w-md mx-auto text-left border border-brand-border space-y-2">
            <div className="flex justify-between"><span className="text-brand-muted">Reference No:</span> <span className="font-bold text-brand-strong">{submittedRef}</span></div>
            <div className="flex justify-between"><span className="text-brand-muted">Service Type:</span> <span className="font-bold">{formData.serviceType}</span></div>
          </div>
          <button onClick={() => setSubmittedRef(null)} className="btn-primary">
            New Request
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="card p-6 space-y-6">
          <h3 className="text-lg font-bold text-brand-text border-b border-brand-border pb-2">Property Service Request</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-brand-text mb-1">Service Type *</label>
              <select
                value={formData.serviceType}
                onChange={e => setFormData({...formData, serviceType: e.target.value})}
                className="w-full p-2 border border-brand-border rounded-md"
              >
                <option>Self-Assessment Update</option>
                <option>Transfer of Ownership</option>
                <option>No Dues Certificate</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-brand-text mb-1">Plot / Built-up Area (Sq.Ft) *</label>
              <input
                type="text"
                required
                value={formData.plotArea}
                onChange={e => setFormData({...formData, plotArea: e.target.value})}
                placeholder="e.g. 1500"
                className="w-full p-2 border border-brand-border rounded-md"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-brand-text mb-1">Property Full Address *</label>
              <textarea
                required
                value={formData.propertyAddress}
                onChange={e => setFormData({...formData, propertyAddress: e.target.value})}
                rows={3}
                className="w-full p-2 border border-brand-border rounded-md"
              ></textarea>
            </div>
          </div>

          <div className="bg-brand-light p-4 rounded-lg space-y-2">
            <h4 className="font-bold text-sm text-brand-text flex items-center gap-1">
              <FileCheck size={16} className="text-brand-primary" /> Checklist
            </h4>
            <ul className="text-xs text-brand-muted list-disc pl-4 space-y-1">
              <li>Sale Deed / Title Deed</li>
              <li>Latest Property Tax Receipt</li>
            </ul>
          </div>

          <button type="submit" className="btn-primary w-full py-3 font-semibold">
            Submit Service Request (Demo)
          </button>
        </form>
      )}
    </div>
  );
}
