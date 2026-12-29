import { useState } from "react";
import { DEMO_PROPERTIES, type PropertyTaxRecord } from "~/services/mockData";
import { Building, CheckCircle2, FileText, ArrowRight, ShieldCheck, Printer } from "lucide-react";

export function PropertyTaxPage() {
  const [properties, setProperties] = useState<PropertyTaxRecord[]>(DEMO_PROPERTIES);
  const [selectedProp, setSelectedProp] = useState<PropertyTaxRecord>(DEMO_PROPERTIES[0]);
  const [isPaying, setIsPaying] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState<string | null>(null);

  const handlePay = () => {
    setIsPaying(true);
    setTimeout(() => {
      setIsPaying(false);
      const receiptNo = `KMC-TAX-REC-${Math.floor(100000 + Math.random() * 900000)}`;
      setPaymentSuccess(receiptNo);

      // Update property state
      const updated = properties.map(p => {
        if (p.id === selectedProp.id) {
          return {
            ...p,
            status: 'Paid' as const,
            currentDues: 0,
            lastPaidDate: new Date().toISOString().split('T')[0],
            lastPaidAmount: p.currentDues,
            history: [
              { date: new Date().toISOString().split('T')[0], receiptNo, amount: p.currentDues, mode: "Simulated UPI / Gateway" },
              ...p.history
            ]
          };
        }
        return p;
      });
      setProperties(updated);
      setSelectedProp(updated.find(p => p.id === selectedProp.id)!);
    }, 1500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white p-6 rounded-xl border border-brand-border shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-brand-text flex items-center gap-2">
            <Building className="text-brand-primary" /> Property Tax Portal
          </h1>
          <p className="text-brand-muted text-sm mt-1">Kolhapur Municipal Corporation (KMC) Property Assessment & Dues</p>
        </div>
        <div className="flex gap-2">
          {properties.map(p => (
            <button
              key={p.id}
              onClick={() => { setSelectedProp(p); setPaymentSuccess(null); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${selectedProp.id === p.id ? 'bg-brand-strong text-white' : 'border border-brand-border text-brand-text hover:bg-brand-light'}`}
            >
              {p.propertyId} ({p.propertyType})
            </button>
          ))}
        </div>
      </div>

      {paymentSuccess ? (
        <div className="card p-8 bg-brand-light border-brand-primary text-center space-y-4">
          <CheckCircle2 className="mx-auto text-brand-primary" size={64} />
          <h2 className="text-2xl font-bold text-brand-text">Payment Successful! (Demo)</h2>
          <p className="text-brand-muted">Your payment has been successfully recorded in the KMC demo gateway.</p>
          <div className="bg-white p-4 rounded-lg max-w-md mx-auto text-left border border-brand-border space-y-2">
            <div className="flex justify-between"><span className="text-brand-muted">Receipt Number:</span> <span className="font-bold">{paymentSuccess}</span></div>
            <div className="flex justify-between"><span className="text-brand-muted">Property ID:</span> <span className="font-bold">{selectedProp.propertyId}</span></div>
            <div className="flex justify-between"><span className="text-brand-muted">Amount Paid:</span> <span className="font-bold text-brand-strong">₹{selectedProp.lastPaidAmount}</span></div>
            <div className="flex justify-between"><span className="text-brand-muted">Date:</span> <span className="font-bold">{selectedProp.lastPaidDate}</span></div>
          </div>
          <div className="flex justify-center gap-4 pt-2">
            <button onClick={() => window.print()} className="btn-outline flex items-center gap-2">
              <Printer size={16} /> Print Receipt
            </button>
            <button onClick={() => setPaymentSuccess(null)} className="btn-primary">
              Back to Property Details
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Details Card */}
          <div className="lg:col-span-2 card p-6 space-y-6">
            <div className="flex justify-between items-start border-b border-brand-border pb-4">
              <div>
                <span className="text-xs uppercase font-bold text-brand-strong tracking-wider">Property Assessment</span>
                <h3 className="text-xl font-bold text-brand-text mt-1">{selectedProp.propertyId}</h3>
                <p className="text-brand-muted text-sm">{selectedProp.address}</p>
              </div>
              <span className={`px-3 py-1 rounded-full text-xs font-bold ${selectedProp.status === 'Paid' ? 'bg-green-100 text-green-800' : 'bg-brand-light text-brand-strong'}`}>
                {selectedProp.status === 'Paid' ? 'All Dues Cleared' : 'Payment Due'}
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-brand-background p-4 rounded-lg border border-brand-border">
                <span className="text-xs text-brand-muted">Owner Name</span>
                <p className="font-semibold text-brand-text mt-1">{selectedProp.ownerName}</p>
              </div>
              <div className="bg-brand-background p-4 rounded-lg border border-brand-border">
                <span className="text-xs text-brand-muted">Ward</span>
                <p className="font-semibold text-brand-text mt-1">{selectedProp.ward}</p>
              </div>
              <div className="bg-brand-background p-4 rounded-lg border border-brand-border">
                <span className="text-xs text-brand-muted">Property Type</span>
                <p className="font-semibold text-brand-text mt-1">{selectedProp.propertyType}</p>
              </div>
              <div className="bg-brand-background p-4 rounded-lg border border-brand-border">
                <span className="text-xs text-brand-muted">Built-up Area</span>
                <p className="font-semibold text-brand-text mt-1">{selectedProp.builtUpArea}</p>
              </div>
            </div>

            {/* Payment Summary */}
            <div className="bg-brand-light p-6 rounded-xl border border-brand-border flex flex-col md:flex-row justify-between items-center gap-4">
              <div>
                <span className="text-sm text-brand-muted">Current Outstanding Dues</span>
                <div className="text-3xl font-extrabold text-brand-strong mt-1">₹{selectedProp.currentDues}</div>
                <p className="text-xs text-brand-muted mt-1">Due Date: {selectedProp.dueDate}</p>
              </div>
              {selectedProp.status === 'Unpaid' ? (
                <button
                  onClick={handlePay}
                  disabled={isPaying}
                  className="btn-primary flex items-center gap-2 w-full md:w-auto justify-center"
                >
                  {isPaying ? "Processing Gateway..." : <>Pay Tax Now <ArrowRight size={18} /></>}
                </button>
              ) : (
                <div className="flex items-center gap-2 text-green-700 font-semibold bg-white px-4 py-2 rounded-lg border border-green-200">
                  <ShieldCheck size={20} /> Verified & Paid
                </div>
              )}
            </div>

            {/* History */}
            <div>
              <h4 className="font-bold text-brand-text mb-3 flex items-center gap-2">
                <FileText size={18} className="text-brand-primary" /> Previous Payment History
              </h4>
              <div className="border border-brand-border rounded-lg overflow-hidden">
                <table className="w-full text-left text-sm">
                  <thead className="bg-brand-light text-brand-text font-semibold border-b border-brand-border">
                    <tr>
                      <th className="p-3">Date</th>
                      <th className="p-3">Receipt No</th>
                      <th className="p-3">Amount</th>
                      <th className="p-3">Mode</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-border">
                    {selectedProp.history.map((h, i) => (
                      <tr key={i} className="hover:bg-brand-background">
                        <td className="p-3">{h.date}</td>
                        <td className="p-3 font-medium text-brand-strong">{h.receiptNo}</td>
                        <td className="p-3">₹{h.amount}</td>
                        <td className="p-3 text-brand-muted">{h.mode || 'Online'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Sidebar Info */}
          <div className="space-y-6">
            <div className="card p-6 space-y-4">
              <h4 className="font-bold text-brand-text">Important Guidelines</h4>
              <ul className="text-sm text-brand-muted space-y-2 list-disc pl-4">
                <li>Property tax payments made online reflect instantly in KMC records.</li>
                <li>Avail 5% rebate if paid before June 30th of the financial year.</li>
                <li>For any discrepancy in built-up area or ownership, file a grievance.</li>
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
