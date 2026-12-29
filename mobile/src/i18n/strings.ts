/**
 * Strings for the app's own screens (loading, error, exit prompt). The website keeps
 * its own translations; the app follows whichever language the website is showing.
 * Brand name, descriptor and disclaimer are copied verbatim from frontend/src/i18n.
 */
export type AppLang = "en" | "mr";

const en = {
  brandName: "Kolhapur Setu",
  descriptor: "Citizen Desk",
  loading: "Loading the Citizen Desk…",
  disclaimer: "Kolhapur Setu is an independent citizen portal, not an official KMC website.",
  offlineTitle: "You're offline",
  offlineBody: "Turn on Wi-Fi or mobile data, then try again.",
  unreachableTitle: "Can't reach Kolhapur Setu",
  unreachableBody: "The app couldn't connect to the Kolhapur Setu server.",
  httpTitle: "Something went wrong",
  httpBody: (code: number) => `The server returned an error (${code}).`,
  crashTitle: "The page stopped unexpectedly",
  crashBody: "Reload the page to continue.",
  configTitle: "App address is not valid",
  retry: "Try again",
  checklistTitle: "Local preview checklist",
  checklist: [
    "The website is running on the laptop with: npm run dev -- --host 127.0.0.1 --port 5173 --strictPort",
    "The phone is connected to the laptop with ADB (USB or wireless debugging).",
    "Port forwarding is on. On the laptop, run: adb reverse tcp:5173 tcp:5173",
  ],
  address: "Address",
  details: "Details",
  exitTitle: "Exit Kolhapur Setu?",
  cancel: "Cancel",
  exit: "Exit",
  blockedTitle: "Link not opened",
  blockedBody: "This link uses an insecure or unsupported address, so the app did not open it.",
  openFailed: "Couldn't open this link on your phone.",
};

const mr: typeof en = {
  brandName: "कोल्हापूर सेतू",
  descriptor: "नागरिक सेवा केंद्र",
  loading: "नागरिक सेवा केंद्र उघडत आहे…",
  disclaimer: "कोल्हापूर सेतू हे एक स्वतंत्र नागरिक पोर्टल आहे, को.म.पा.चे अधिकृत संकेतस्थळ नाही.",
  offlineTitle: "इंटरनेट कनेक्शन नाही",
  offlineBody: "वाय-फाय किंवा मोबाइल डेटा सुरू करा आणि पुन्हा प्रयत्न करा.",
  unreachableTitle: "कोल्हापूर सेतूशी संपर्क होऊ शकला नाही",
  unreachableBody: "ॲप कोल्हापूर सेतू सर्व्हरशी जोडले जाऊ शकले नाही.",
  httpTitle: "काहीतरी चुकले",
  httpBody: (code: number) => `सर्व्हरने त्रुटी दिली (${code}).`,
  crashTitle: "पान अनपेक्षितपणे बंद झाले",
  crashBody: "पुढे जाण्यासाठी पान पुन्हा उघडा.",
  configTitle: "ॲपचा पत्ता योग्य नाही",
  retry: "पुन्हा प्रयत्न करा",
  checklistTitle: "स्थानिक पूर्वावलोकन तपासणी",
  checklist: [
    "लॅपटॉपवर वेबसाइट या आदेशाने सुरू आहे: npm run dev -- --host 127.0.0.1 --port 5173 --strictPort",
    "फोन ADB द्वारे लॅपटॉपशी जोडलेला आहे (USB किंवा वायरलेस डीबगिंग).",
    "पोर्ट फॉरवर्डिंग सुरू आहे. लॅपटॉपवर हा आदेश चालवा: adb reverse tcp:5173 tcp:5173",
  ],
  address: "पत्ता",
  details: "तपशील",
  exitTitle: "कोल्हापूर सेतूमधून बाहेर पडायचे?",
  cancel: "रद्द करा",
  exit: "बाहेर पडा",
  blockedTitle: "दुवा उघडला नाही",
  blockedBody: "हा दुवा असुरक्षित किंवा असमर्थित पत्ता वापरतो, म्हणून ॲपने तो उघडला नाही.",
  openFailed: "हा दुवा तुमच्या फोनवर उघडता आला नाही.",
};

export type AppStrings = typeof en;
export const STRINGS: Record<AppLang, AppStrings> = { en, mr };
