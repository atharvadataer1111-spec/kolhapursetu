import { useState } from "react";
import { DEMO_WATER_ACCOUNTS, type WaterTaxRecord } from "~/services/mockData";
import { Droplets, CheckCircle2, FileText, ArrowRight, Printer } from "lucide-react";

export function WaterTaxPage() {
  const [accounts, setAccounts] = useState<WaterTaxRecord[]>(DEMO_WATER_ACCOUNTS);
  const [selectedAcc, setSelectedAcc] = useState<WaterTaxRecord>(DEMO_WATER_ACCOUNTS[0]);
  const [isPaying, setIsPaying] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState<string | null>(null);

  const handlePay = () => {
    setIsPaying(true);
    setTimeout(() => {
      setIsPaying(false);
      const receiptNo = `KMC-WAT-REC-${Math.floor(100000 + Math.random() * 900000)}`;
      setPaymentSuccess(receiptNo);

      const updated = accounts.map(a => {
        if (a.id === selectedAcc.id) {
          return {
            ...a,
            status: 'Paid' as const,
            currentDues: 0,
            history: [
              { date: new Date().toISOString().split('T')[0], receiptNo, amount: a.currentDues },
              ...a.history
            ]
          };
        }
        return a;
      });
      setAccounts(updated);
      setSelectedAcc(updated.find(a => a.id === selectedAcc.id)!);
    }, 1500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white p-6 rounded-xl border border-brand-border shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-brand-text flex items-center gap-2">
            <Droplets className="text-brand-primary" /> Water Tax & Metering
          </h1>
          <p className="text-brand-muted text-sm mt-1">Kolhapur Municipal Water Supply Department</p>
        </div>
      </div>

      {paymentSuccess ? (
        <div className="card p-8 bg-brand-light border-brand-primary text-center space-y-4">
          <CheckCircle2 className="mx-auto text-brand-primary" size={64} />
          <h2 className="text-2xl font-bold text-brand-text">Water Tax Payment Successful! (Demo)</h2>
          <div className="bg-white p-4 rounded-lg max-w-md mx-auto text-left border border-brand-border space-y-2">
            <div className="flex justify-between"><span className="text-brand-muted">Receipt Number:</span> <span className="font-bold">{paymentSuccess}</span></div>
            <div className="flex justify-between"><span className="text-brand-muted">Consumer No:</span> <span className="font-bold">{selectedAcc.consumerNo}</span></div>
            <div className="flex justify-between"><span className="text-brand-muted">Date:</span> <span className="font-bold">{new Date().toISOString().split('T')[0]}</span></div>
          </div>
          <div className="flex justify-center gap-4 pt-2">
            <button onClick={() => window.print()} className="btn-outline flex items-center gap-2">
              <Printer size={16} /> Print Receipt
            </button>
            <button onClick={() => setPaymentSuccess(null)} className="btn-primary">
              Back to Connection Details
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 card p-6 space-y-6">
            <div className="flex justify-between items-start border-b border-brand-border pb-4">
              <div>
                <span className="text-xs uppercase font-bold text-brand-strong tracking-wider">Water Connection</span>
                <h3 className="text-xl font-bold text-brand-text mt-1">{selectedAcc.consumerNo}</h3>
                <p className="text-brand-muted text-sm">{selectedAcc.address}</p>
              </div>
              <span className={`px-3 py-1 rounded-full text-xs font-bold ${selectedAcc.status === 'Paid' ? 'bg-green-100 text-green-800' : 'bg-brand-light text-brand-strong'}`}>
                {selectedAcc.status === 'Paid' ? 'Paid' : 'Dues Pending'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="bg-brand-background p-4 rounded-lg border border-brand-border">
                <span className="text-xs text-brand-muted">Account Holder</span>
                <p className="font-semibold text-brand-text mt-1">{selectedAcc.holderName}</p>
              </div>
              <div className="bg-brand-background p-4 rounded-lg border border-brand-border">
                <span className="text-xs text-brand-muted">Meter Number</span>
                <p className="font-semibold text-brand-text mt-1">{selectedAcc.meterNo}</p>
              </div>
            </div>

            <div className="bg-brand-light p-6 rounded-xl border border-brand-border flex justify-between items-center">
              <div>
                <span className="text-sm text-brand-muted">Water Dues Outstanding</span>
                <div className="text-3xl font-extrabold text-brand-strong mt-1">₹{selectedAcc.currentDues}</div>
              </div>
              {selectedAcc.status === 'Unpaid' && (
                <button
                  onClick={handlePay}
                  disabled={isPaying}
                  className="btn-primary flex items-center gap-2"
                >
                  {isPaying ? "Processing..." : <>Pay Dues <ArrowRight size={18} /></>}
                </button>
              )}
            </div>

            <div>
              <h4 className="font-bold text-brand-text mb-3 flex items-center gap-2">
                <FileText size={18} className="text-brand-primary" /> Past Receipts
              </h4>
              <div className="border border-brand-border rounded-lg overflow-hidden">
                <table className="w-full text-left text-sm">
                  <thead className="bg-brand-light text-brand-text font-semibold border-b border-brand-border">
                    <tr>
                      <th className="p-3">Date</th>
                      <th className="p-3">Receipt No</th>
                      <th className="p-3">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-border">
                    {selectedAcc.history.map((h, i) => (
                      <tr key={i}>
                        <td className="p-3">{h.date}</td>
                        <td className="p-3 font-medium text-brand-strong">{h.receiptNo}</td>
                        <td className="p-3">₹{h.amount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="card p-6 space-y-4 h-fit">
            <h4 className="font-bold text-brand-text">Water Helpline</h4>
            <p className="text-sm text-brand-muted">For reporting water leakages, pipeline repairs, or contaminated water complaints, please call KMC Water Helpline or log a grievance.</p>
          </div>
        </div>
      )}
    </div>
  );
}
