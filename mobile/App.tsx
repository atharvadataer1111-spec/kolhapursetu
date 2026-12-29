import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, BackHandler, KeyboardAvoidingView, Linking, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import type {
  ShouldStartLoadRequest,
  WebViewErrorEvent,
  WebViewHttpErrorEvent,
  WebViewMessageEvent,
  WebViewNavigation,
  WebViewOpenWindowEvent,
} from "react-native-webview/lib/WebViewTypes";

import { SITE_URL } from "./src/config/site";
import { decideUrl, isSiteUrl, siteUrlProblem } from "./src/navigation/urlPolicy";
import { BACK_JS, BRIDGE_JS, parseBridgeMessage } from "./src/webview/bridge";
import { LoadingScreen } from "./src/components/LoadingScreen";
import { ErrorScreen, classifyLoadError, type LoadFailure } from "./src/components/ErrorScreen";
import { STRINGS, type AppLang } from "./src/i18n/strings";
import { colors } from "./src/theme";

export default function App() {
  return (
    <SafeAreaProvider>
      <CitizenDeskShell />
    </SafeAreaProvider>
  );
}

// react-native-webview 14 declares `class WebView<P = undefined> extends Component<WebViewProps & P>`.
// Under TypeScript 6 strict mode `WebViewProps & undefined` is `never`, so name an empty extra-props type.
type NoExtraProps = Record<never, never>;

/** How long to wait for the page to answer a back press before handling it natively. */
const BACK_REPLY_TIMEOUT_MS = 400;

function CitizenDeskShell() {
  const insets = useSafeAreaInsets();
  const webRef = useRef<WebView<NoExtraProps>>(null);

  const configProblem = useMemo(siteUrlProblem, []);
  const [instance, setInstance] = useState(0); // bump to remount the WebView (retry)
  const [sourceUri, setSourceUri] = useState(SITE_URL);
  const [firstLoadDone, setFirstLoadDone] = useState(false);
  const [progress, setProgress] = useState(1);
  const [failure, setFailure] = useState<LoadFailure | null>(
    configProblem ? { kind: "config", detail: configProblem } : null,
  );
  const [failedUrl, setFailedUrl] = useState(SITE_URL);
  const [lang, setLang] = useState<AppLang>("en");
  const s = STRINGS[lang];

  // Refs mirror state for the hardware-back listener, which is registered once.
  const canGoBack = useRef(false);
  const lastSiteUrl = useRef(SITE_URL);
  const stringsRef = useRef(s);
  stringsRef.current = s;
  const failureRef = useRef(failure);
  failureRef.current = failure;
  const backTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- Leaving the WebView: browser, dialler, mail ----------------------------------
  const openExternally = useCallback((url: string) => {
    Linking.openURL(url).catch(() => Alert.alert(stringsRef.current.openFailed));
  }, []);

  const route = useCallback(
    (url: string): boolean => {
      const d = decideUrl(url);
      if (d.action === "load") return true;
      if (d.action === "external") openExternally(d.url);
      else Alert.alert(stringsRef.current.blockedTitle, stringsRef.current.blockedBody);
      return false;
    },
    [openExternally],
  );

  const onShouldStartLoadWithRequest = useCallback((req: ShouldStartLoadRequest) => route(req.url), [route]);

  // target="_blank" links and window.open(): never open a second WebView.
  const onOpenWindow = useCallback(
    (e: WebViewOpenWindowEvent) => {
      const url = e.nativeEvent.targetUrl;
      if (decideUrl(url).action === "load") {
        webRef.current?.injectJavaScript(`window.location.assign(${JSON.stringify(url)}); true;`);
      } else {
        route(url);
      }
    },
    [route],
  );

  // ---- Navigation state, page messages ----------------------------------------------
  const onNavigationStateChange = useCallback((nav: WebViewNavigation) => {
    canGoBack.current = nav.canGoBack;
    if (isSiteUrl(nav.url)) lastSiteUrl.current = nav.url;
  }, []);

  const confirmExit = useCallback(() => {
    const t = stringsRef.current;
    Alert.alert(t.exitTitle, undefined, [
      { text: t.cancel, style: "cancel" },
      { text: t.exit, style: "destructive", onPress: () => BackHandler.exitApp() },
    ]);
  }, []);

  const nativeBack = useCallback(() => {
    if (canGoBack.current) webRef.current?.goBack();
    else confirmExit();
  }, [confirmExit]);

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      if (!isSiteUrl(e.nativeEvent.url)) return; // only trust our own page
      const msg = parseBridgeMessage(e.nativeEvent.data);
      if (!msg) return;
      if (msg.type === "lang") setLang(msg.lang.toLowerCase().startsWith("mr") ? "mr" : "en");
      if (msg.type === "back" && backTimer.current) {
        clearTimeout(backTimer.current);
        backTimer.current = null;
        if (!msg.handled) nativeBack();
      }
    },
    [nativeBack],
  );

  // ---- Android hardware back --------------------------------------------------------
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (failureRef.current) {
        confirmExit();
        return true;
      }
      // Ask the page first (closes an open menu); fall back to native if it doesn't answer.
      if (backTimer.current) clearTimeout(backTimer.current);
      backTimer.current = setTimeout(() => {
        backTimer.current = null;
        nativeBack();
      }, BACK_REPLY_TIMEOUT_MS);
      webRef.current?.injectJavaScript(BACK_JS);
      return true;
    });
    return () => {
      sub.remove();
      if (backTimer.current) clearTimeout(backTimer.current);
    };
  }, [confirmExit, nativeBack]);

  // ---- Failures and retry -----------------------------------------------------------
  const onError = useCallback((e: WebViewErrorEvent) => {
    setFailedUrl(e.nativeEvent.url || lastSiteUrl.current);
    setFailure(classifyLoadError(e.nativeEvent.description));
  }, []);

  const onHttpError = useCallback((e: WebViewHttpErrorEvent) => {
    const { statusCode, description, url } = e.nativeEvent;
    if (statusCode < 400 || !isSiteUrl(url)) return;
    setFailedUrl(url);
    setFailure({ kind: "http", status: statusCode, detail: description || `HTTP ${statusCode}` });
  }, []);

  const onRenderProcessGone = useCallback(() => {
    setFailedUrl(lastSiteUrl.current);
    setFailure({ kind: "crash", detail: "WebView render process ended" });
  }, []);

  const retry = useCallback(() => {
    setFailure(null);
    setFirstLoadDone(false);
    setProgress(1);
    setSourceUri(lastSiteUrl.current);
    setInstance((n) => n + 1);
  }, []);

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {/* Edge-to-edge: paint behind the status bar to match the website's top bar. */}
      <View style={{ height: insets.top, backgroundColor: colors.strong }} />

      <KeyboardAvoidingView behavior="padding" style={styles.body}>
        {!configProblem && (
          <WebView<NoExtraProps>
            key={instance}
            ref={webRef}
            source={{ uri: sourceUri }}
            style={styles.webview}
            // Every URL goes through urlPolicy; nothing is auto-opened by the library.
            originWhitelist={["*"]}
            onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
            setSupportMultipleWindows
            onOpenWindow={onOpenWindow}
            javaScriptEnabled
            domStorageEnabled // keeps the website's localStorage: demo login, language, text size
            mixedContentMode="never"
            allowFileAccess={false}
            injectedJavaScript={BRIDGE_JS}
            onMessage={onMessage}
            onNavigationStateChange={onNavigationStateChange}
            onLoadProgress={(e) => setProgress(e.nativeEvent.progress)}
            onLoadEnd={() => setFirstLoadDone(true)}
            onError={onError}
            onHttpError={onHttpError}
            onRenderProcessGone={onRenderProcessGone}
            renderError={() => <View style={styles.blank} />}
            webviewDebuggingEnabled={__DEV__}
          />
        )}

        {firstLoadDone && !failure && progress < 1 && (
          <View style={styles.progressTrack} pointerEvents="none">
            <View style={[styles.progressBar, { width: `${Math.max(progress, 0.1) * 100}%` }]} />
          </View>
        )}
        {!firstLoadDone && !failure && <LoadingScreen s={s} />}
        {failure && <ErrorScreen s={s} failure={failure} url={failedUrl} onRetry={retry} />}
      </KeyboardAvoidingView>

      {/* Keep page content clear of the gesture/navigation bar. */}
      <View style={{ height: insets.bottom, backgroundColor: colors.white }} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.white },
  body: { flex: 1 },
  webview: { flex: 1, backgroundColor: colors.surface },
  blank: { ...StyleSheet.absoluteFill, backgroundColor: colors.surface },
  progressTrack: { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: colors.light },
  progressBar: { height: 3, backgroundColor: colors.primary },
});
