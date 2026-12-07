import type { Note, Scope } from "@herebefore/shared";
import { Image } from "expo-image";
import * as Linking from "expo-linking";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, fonts, space } from "../theme";

const SCOPE_LABEL: Record<Scope, string> = {
  spot: "Right here",
  street: "This street",
  neighborhood: "Nearby",
  city: "This town",
  region: "This region",
};

export function NoteCard({ note }: { note: Note }) {
  return (
    <View style={styles.card} testID="note-card">
      {note.image ? (
        <View>
          <Image
            source={{ uri: note.image.thumbUrl }}
            style={styles.image}
            contentFit="cover"
            transition={200}
            accessibilityLabel={`Photo for ${note.title}`}
          />
          <Pressable
            onPress={() => Linking.openURL(note.image!.pageUrl)}
            accessibilityRole="link"
            accessibilityLabel="Photo credit and license"
            hitSlop={8}
            style={styles.credit}
          >
            <Text style={styles.creditText}>
              {note.image.credit ? `Photo: ${note.image.credit}` : "Photo via Wikimedia · credit & license ↗"}
            </Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.body}>
        <View style={styles.metaRow}>
          <Text style={styles.era}>{note.era}</Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{SCOPE_LABEL[note.scope]}</Text>
          </View>
        </View>

        <Text style={styles.title} accessibilityRole="header">
          {note.title}
        </Text>
        <Text style={styles.text}>{note.body}</Text>

        <View style={styles.sources}>
          {note.sources.map((s) => (
            <Pressable key={s.url} onPress={() => Linking.openURL(s.url)} accessibilityRole="link" hitSlop={6}>
              <Text style={styles.source} testID="note-source">
                {s.publisher}: <Text style={styles.sourceTitle}>{s.title}</Text> ↗
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.rule,
    overflow: "hidden",
    marginBottom: space.md,
  },
  image: { width: "100%", aspectRatio: 16 / 10, backgroundColor: colors.rule },
  credit: {
    position: "absolute",
    right: 8,
    bottom: 8,
    backgroundColor: "rgba(31,27,22,0.72)",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  creditText: { color: "#fff", fontFamily: fonts.sans, fontSize: 11 },
  body: { padding: space.md, paddingTop: 14 },
  metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  era: {
    fontFamily: fonts.serif,
    fontSize: 15,
    fontStyle: "italic",
    color: colors.accent,
    flexShrink: 1,
    marginRight: space.sm,
  },
  badge: { backgroundColor: colors.accentSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: {
    fontFamily: fonts.sans,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: colors.accent,
  },
  title: { fontFamily: fonts.serif, fontSize: 22, lineHeight: 27, fontWeight: "700", color: colors.ink, marginBottom: 8 },
  text: { fontFamily: fonts.serif, fontSize: 17, lineHeight: 26, color: colors.ink },
  sources: {
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.rule,
    gap: 6,
  },
  source: { fontFamily: fonts.sans, fontSize: 13, color: colors.inkSoft },
  sourceTitle: { color: colors.accent, textDecorationLine: "underline" },
});
