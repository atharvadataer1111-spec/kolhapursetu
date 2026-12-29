export interface PropertyTaxRecord {
  id: string;
  propertyId: string;
  ownerName: string;
  address: string;
  ward: string;
  propertyType: string;
  builtUpArea: string;
  currentDues: number;
  dueDate: string;
  status: 'Unpaid' | 'Paid';
  lastPaidDate?: string;
  lastPaidAmount?: number;
  history: Array<{
    date: string;
    receiptNo: string;
    amount: number;
    mode: string;
  }>;
}

export interface WaterTaxRecord {
  id: string;
  consumerNo: string;
  holderName: string;
  address: string;
  meterNo: string;
  currentDues: number;
  dueDate: string;
  status: 'Unpaid' | 'Paid';
  history: Array<{
    date: string;
    receiptNo: string;
    amount: number;
  }>;
}

export const DEMO_PROPERTIES: PropertyTaxRecord[] = [
  {
    id: "prop-1",
    propertyId: "KMC-PR-98214",
    ownerName: "Rajesh Patil",
    address: "Plot 42, Shahupuri 5th Lane, Kolhapur",
    ward: "Ward 12",
    propertyType: "Residential",
    builtUpArea: "1,450 sq.ft.",
    currentDues: 4850,
    dueDate: "2027-01-31",
    status: "Unpaid",
    history: [
      { date: "2025-12-15", receiptNo: "REC-2025-881", amount: 4500, mode: "Online UPI" },
      { date: "2024-12-10", receiptNo: "REC-2024-412", amount: 4200, mode: "Net Banking" }
    ]
  },
  {
    id: "prop-2",
    propertyId: "KMC-PR-98215",
    ownerName: "Rajesh Patil",
    address: "Shop 12, Tarabai Park Commercial Complex, Kolhapur",
    ward: "Ward 8",
    propertyType: "Commercial",
    builtUpArea: "600 sq.ft.",
    currentDues: 12400,
    dueDate: "2027-01-31",
    status: "Unpaid",
    history: [
      { date: "2025-12-18", receiptNo: "REC-2025-902", amount: 11500, mode: "Credit Card" }
    ]
  }
];

export const DEMO_WATER_ACCOUNTS: WaterTaxRecord[] = [
  {
    id: "water-1",
    consumerNo: "KMC-WAT-5541",
    holderName: "Rajesh Patil",
    address: "Plot 42, Shahupuri 5th Lane, Kolhapur",
    meterNo: "MTR-99821",
    currentDues: 850,
    dueDate: "2027-01-15",
    status: "Unpaid",
    history: [
      { date: "2025-11-20", receiptNo: "W-REC-551", amount: 780 },
      { date: "2025-10-18", receiptNo: "W-REC-412", amount: 810 }
    ]
  }
];
