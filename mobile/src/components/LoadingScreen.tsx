import { ActivityIndicator, Image, StyleSheet, Text, View } from "react-native";
import { colors } from "../theme";
import type { AppStrings } from "../i18n/strings";

/** Branded cover shown until the website's first page has finished loading. */
export function LoadingScreen({ s }: { s: AppStrings }) {
  return (
    <View style={styles.root} accessibilityRole="progressbar" accessibilityLabel={s.loading}>
      <View style={styles.center}>
        <Image source={require("../../assets/brand-mark.png")} style={styles.mark} accessibilityIgnoresInvertColors />
        <Text style={styles.name}>{s.brandName}</Text>
        <Text style={styles.descriptor}>{s.descriptor}</Text>
        <ActivityIndicator size="large" color={colors.strong} style={styles.spinner} />
        <Text style={styles.loading}>{s.loading}</Text>
      </View>
      <Text style={styles.disclaimer}>{s.disclaimer}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: colors.surface, paddingHorizontal: 28, paddingBottom: 24 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  mark: { width: 88, height: 88, marginBottom: 18 },
  name: { fontSize: 26, fontWeight: "700", color: colors.text },
  descriptor: { fontSize: 15, fontWeight: "600", color: colors.strong, marginTop: 2 },
  spinner: { marginTop: 32 },
  loading: { fontSize: 14, color: colors.muted, marginTop: 12 },
  disclaimer: { fontSize: 12, lineHeight: 17, color: colors.muted, textAlign: "center" },
});
