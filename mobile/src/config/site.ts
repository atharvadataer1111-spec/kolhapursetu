/**
 * Where the app loads Kolhapur Setu from. This is the ONLY place the address is set.
 *
 * LOCAL DEVELOPMENT APP: the Vite dev server on the laptop, reached from the phone
 * through ADB reverse (the phone's 127.0.0.1:5173 is tunnelled to the laptop's port 5173).
 *   Laptop, in frontend/:  npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
 *   Laptop, once per ADB connection:  adb reverse tcp:5173 tcp:5173
 *
 * The standalone build bakes this value in, and plugins/withLocalCleartext.js allows
 * plain HTTP for this host only, so changing it requires a rebuild.
 * (For the Wi-Fi alternative, `npm run set-ip` writes the laptop's LAN address here.)
 */
export const SITE_URL = "http://127.0.0.1:5173/";
