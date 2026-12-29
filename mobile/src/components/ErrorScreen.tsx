import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { colors } from "../theme";
import type { AppStrings } from "../i18n/strings";

export type LoadFailure =
  | { kind: "offline"; detail: string }
  | { kind: "unreachable"; detail: string }
  | { kind: "http"; status: number; detail: string }
  | { kind: "crash"; detail: string }
  | { kind: "config"; detail: string };

/** Android WebView error descriptions are Chromium net error names. */
export function classifyLoadError(description: string): LoadFailure {
  const detail = description || "Unknown error";
  if (/INTERNET_DISCONNECTED|NETWORK_CHANGED/i.test(detail)) return { kind: "offline", detail };
  return { kind: "unreachable", detail };
}

type Props = { s: AppStrings; failure: LoadFailure; url: string; onRetry: () => void };

/** Full-screen replacement for the WebView whenever a page cannot be shown. */
export function ErrorScreen({ s, failure, url, onRetry }: Props) {
  const [title, body] = {
    offline: [s.offlineTitle, s.offlineBody],
    unreachable: [s.unreachableTitle, s.unreachableBody],
    http: [s.httpTitle, failure.kind === "http" ? s.httpBody(failure.status) : ""],
    crash: [s.crashTitle, s.crashBody],
    config: [s.configTitle, ""],
  }[failure.kind];
  // The checklist helps when the laptop's dev server can't be reached; it is not useful when the phone itself is offline.
  const showChecklist = failure.kind === "unreachable" || failure.kind === "http";

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.icon}>
        <Text style={styles.iconText}>!</Text>
      </View>
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
      {body ? <Text style={styles.body}>{body}</Text> : null}

      {failure.kind !== "config" && (
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
        >
          <Text style={styles.buttonText}>{s.retry}</Text>
        </Pressable>
      )}

      {showChecklist && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{s.checklistTitle}</Text>
          {s.checklist.map((item, i) => (
            <Text key={i} style={styles.item}>{`${i + 1}. ${item}`}</Text>
          ))}
        </View>
      )}

      <View style={styles.meta}>
        <Text style={styles.metaText} selectable>{`${s.address}: ${url}`}</Text>
        <Text style={styles.metaText} selectable>{`${s.details}: ${failure.detail}`}</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: colors.surface },
  content: { flexGrow: 1, justifyContent: "center", padding: 28 },
  icon: {
    alignSelf: "center", width: 64, height: 64, borderRadius: 32, marginBottom: 20,
    backgroundColor: colors.light, borderWidth: 2, borderColor: colors.primary, alignItems: "center", justifyContent: "center",
  },
  iconText: { fontSize: 30, fontWeight: "800", color: colors.strong },
  title: { fontSize: 22, fontWeight: "700", color: colors.text, textAlign: "center" },
  body: { fontSize: 15, lineHeight: 22, color: colors.muted, textAlign: "center", marginTop: 8 },
  button: { alignSelf: "center", marginTop: 24, minWidth: 180, paddingVertical: 14, paddingHorizontal: 28, borderRadius: 12, backgroundColor: colors.strong },
  buttonPressed: { backgroundColor: colors.strongPressed },
  buttonText: { color: colors.white, fontSize: 16, fontWeight: "700", textAlign: "center" },
  card: { marginTop: 28, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  cardTitle: { fontSize: 14, fontWeight: "700", color: colors.text, marginBottom: 8 },
  item: { fontSize: 13, lineHeight: 19, color: colors.text, marginTop: 4 },
  meta: { marginTop: 20 },
  metaText: { fontSize: 12, lineHeight: 17, color: colors.muted, textAlign: "center" },
});
