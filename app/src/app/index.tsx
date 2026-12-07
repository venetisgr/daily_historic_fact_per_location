import type { NotesResponse } from "@herebefore/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { NoteCard } from "../components/NoteCard";
import { fetchNotes, NotesError } from "../lib/api";
import { currentFix, LocationDeniedError, metresBetween, parseCoordinates, type Fix } from "../lib/location";
import { colors, fonts, space } from "../theme";

type State =
  | { kind: "locating" }
  | { kind: "loading"; fix: Fix }
  | { kind: "ready"; fix: Fix; data: NotesResponse }
  | { kind: "denied" }
  | { kind: "error"; message: string; fix?: Fix };

const PRESETS = [
  { label: "Tysons, VA", lat: 38.9187, lon: -77.2311 },
  { label: "Constitution Ave, DC", lat: 38.8921, lon: -77.026 },
];

/** Moving less than this does not change what there is to say. */
const MOVED_ENOUGH_M = 150;

export default function HereScreen() {
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<State>({ kind: "locating" });
  const [coordText, setCoordText] = useState("");
  const [coordError, setCoordError] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const request = useRef(0);

  const load = useCallback(async (fix: Fix) => {
    const id = ++request.current;
    setState({ kind: "loading", fix });
    try {
      const data = await fetchNotes({
        lat: fix.lat,
        lon: fix.lon,
        ...(fix.accuracyM !== undefined ? { accuracyM: fix.accuracyM } : {}),
        ...(fix.place ? { place: fix.place } : {}),
      });
      if (id === request.current) setState({ kind: "ready", fix, data });
    } catch (error) {
      if (id !== request.current) return;
      const message = error instanceof NotesError ? error.message : "Something went wrong.";
      setState({ kind: "error", message, fix });
    }
  }, []);

  const locate = useCallback(async () => {
    const id = ++request.current;
    setState({ kind: "locating" });
    try {
      const fix = await currentFix();
      if (id === request.current) await load(fix);
    } catch (error) {
      if (id !== request.current) return;
      if (error instanceof LocationDeniedError) setState({ kind: "denied" });
      else setState({ kind: "error", message: "Couldn't find your location. Try again, or enter a place below." });
    }
  }, [load]);

  useEffect(() => {
    void locate();
  }, [locate]);

  /** A GPS fix is re-taken; a typed place is simply fetched again. */
  const refresh = useCallback(() => {
    const fix = "fix" in state ? state.fix : undefined;
    return fix && fix.source === "manual" ? load(fix) : locate();
  }, [state, load, locate]);

  // Coming back to the app (after reading a source, or after a walk): fetch
  // again only if the person has actually moved.
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    const sub = AppState.addEventListener("change", (status) => {
      const now = latest.current;
      if (status !== "active" || now.kind !== "ready" || now.fix.source !== "gps") return;
      const shown = now.fix;
      const id = request.current;
      currentFix()
        .then((fix) => {
          if (id === request.current && metresBetween(shown, fix) > MOVED_ENOUGH_M) void load(fix);
        })
        .catch(() => {});
    });
    return () => sub.remove();
  }, [load]);

  const submitCoords = () => {
    const parsed = parseCoordinates(coordText);
    setCoordError(!parsed);
    if (parsed) void load({ ...parsed, source: "manual" });
  };

  const busy = state.kind === "locating" || state.kind === "loading";
  const fix = "fix" in state ? state.fix : undefined;
  const place = state.kind === "ready" ? state.data.place : undefined;
  // Most specific name as the headline, the wider area underneath. With no
  // names at all the label is a coordinate pair, shown whole.
  const names = place
    ? [place.street, place.neighborhood, place.city, place.region].filter(
        (v, i, all): v is string => !!v && all.indexOf(v) === i,
      )
    : [];
  const headline = names[0] ?? place?.label;
  const rest = names.slice(1, 3);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xl }]}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={false} onRefresh={refresh} tintColor={colors.accent} />}
    >
      <View style={styles.column}>
        <View style={styles.topRow}>
          <Text style={styles.brand}>HERE BEFORE</Text>
          {state.kind === "ready" ? (
            <Pressable onPress={refresh} accessibilityRole="button" hitSlop={12} testID="refresh">
              <Text style={styles.refresh}>Refresh</Text>
            </Pressable>
          ) : null}
        </View>

        {place ? (
          <View style={styles.header}>
            <Text style={styles.youAre}>{place.street ? "You are on" : "You are in"}</Text>
            <Text style={styles.place} accessibilityRole="header" testID="place-label">
              {headline}
            </Text>
            {rest.length ? <Text style={styles.placeSub}>{rest.join(", ")}</Text> : null}
          </View>
        ) : (
          <View style={styles.header}>
            <Text style={styles.place} accessibilityRole="header">
              {state.kind === "denied" ? "Where are you?" : state.kind === "error" ? "Hmm." : "Finding you…"}
            </Text>
          </View>
        )}

        {busy ? (
          <View style={styles.center} testID="loading">
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.status}>
              {state.kind === "locating" ? "Getting your location…" : "Reading what's been written about this place…"}
            </Text>
          </View>
        ) : null}

        {state.kind === "denied" ? (
          <Text style={styles.message}>
            Here Before needs your location to tell you about where you are. You can allow it in Settings, or enter
            coordinates below to explore any place.
          </Text>
        ) : null}

        {state.kind === "error" ? (
          <View style={styles.notice} testID="error">
            <Text style={styles.message}>{state.message}</Text>
            <Pressable style={styles.button} onPress={() => (state.fix ? load(state.fix) : locate())} accessibilityRole="button">
              <Text style={styles.buttonText}>Try again</Text>
            </Pressable>
          </View>
        ) : null}

        {state.kind === "ready" && state.data.status === "empty" ? (
          <Text style={styles.message} testID="empty">
            Nothing reliable is written about this exact area yet. Try again a few streets on.
          </Text>
        ) : null}

        {state.kind === "ready" ? state.data.notes.map((note) => <NoteCard key={note.id} note={note} />) : null}

        {state.kind === "ready" && state.data.notes.length ? (
          <Text style={styles.footnote}>
            Notes are written by AI from the linked sources. Tap a source to check it. Text from Wikipedia is available
            under CC BY-SA 4.0.
          </Text>
        ) : null}

        <View style={styles.picker}>
          <Pressable
            onPress={() => setShowPicker((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showPicker || state.kind === "denied" }}
            hitSlop={8}
          >
            <Text style={styles.pickerToggle} testID="picker-toggle">
              {showPicker || state.kind === "denied" ? "Explore another place" : "Explore another place ›"}
            </Text>
          </Pressable>

          {showPicker || state.kind === "denied" ? (
            <View style={styles.pickerBody}>
              <View style={styles.presets}>
                {PRESETS.map((p) => (
                  <Pressable
                    key={p.label}
                    style={styles.chip}
                    onPress={() => load({ lat: p.lat, lon: p.lon, source: "manual" })}
                    accessibilityRole="button"
                  >
                    <Text style={styles.chipText}>{p.label}</Text>
                  </Pressable>
                ))}
                <Pressable style={styles.chip} onPress={() => locate()} accessibilityRole="button">
                  <Text style={styles.chipText}>My location</Text>
                </Pressable>
              </View>
              <View style={styles.inputRow}>
                <TextInput
                  style={[styles.input, coordError && styles.inputError]}
                  value={coordText}
                  onChangeText={(t) => {
                    setCoordText(t);
                    setCoordError(false);
                  }}
                  onSubmitEditing={submitCoords}
                  placeholder="38.8921, -77.0260"
                  placeholderTextColor={colors.inkFaint}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="numbers-and-punctuation"
                  returnKeyType="go"
                  accessibilityLabel="Latitude and longitude"
                  testID="coord-input"
                />
                <Pressable style={styles.button} onPress={submitCoords} accessibilityRole="button" testID="coord-go">
                  <Text style={styles.buttonText}>Go</Text>
                </Pressable>
              </View>
              {coordError ? <Text style={styles.inputHint}>Enter latitude, longitude — for example 38.8921, -77.0260</Text> : null}
            </View>
          ) : null}

          {fix ? (
            <Text style={styles.coords}>
              {fix.lat.toFixed(4)}, {fix.lon.toFixed(4)}
            </Text>
          ) : null}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.paper },
  content: { paddingHorizontal: space.md, alignItems: "center" },
  column: { width: "100%", maxWidth: 560 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.md },
  brand: { fontFamily: fonts.sans, fontSize: 12, fontWeight: "700", letterSpacing: 2.4, color: colors.accent },
  refresh: { fontFamily: fonts.sans, fontSize: 14, fontWeight: "600", color: colors.accent },
  header: { marginBottom: space.lg },
  youAre: { fontFamily: fonts.serif, fontStyle: "italic", fontSize: 16, color: colors.inkSoft, marginBottom: 2 },
  place: { fontFamily: fonts.serif, fontSize: 34, lineHeight: 39, fontWeight: "700", color: colors.ink },
  placeSub: { fontFamily: fonts.sans, fontSize: 15, color: colors.inkSoft, marginTop: 6 },
  center: { alignItems: "center", paddingVertical: space.xl, gap: space.md },
  status: { fontFamily: fonts.serif, fontStyle: "italic", fontSize: 16, color: colors.inkSoft, textAlign: "center" },
  notice: { gap: space.md, alignItems: "flex-start", marginBottom: space.lg },
  message: { fontFamily: fonts.serif, fontSize: 17, lineHeight: 26, color: colors.ink, marginBottom: space.md },
  button: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingHorizontal: 18,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { color: "#fff", fontFamily: fonts.sans, fontSize: 16, fontWeight: "600" },
  footnote: { fontFamily: fonts.sans, fontSize: 12, lineHeight: 18, color: colors.inkFaint, marginTop: space.xs },
  picker: { marginTop: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.rule },
  pickerToggle: { fontFamily: fonts.sans, fontSize: 15, fontWeight: "600", color: colors.accent },
  pickerBody: { marginTop: space.md, gap: space.md },
  presets: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: {
    borderWidth: 1,
    borderColor: colors.rule,
    backgroundColor: colors.card,
    borderRadius: 999,
    paddingHorizontal: 14,
    minHeight: 40,
    justifyContent: "center",
  },
  chipText: { fontFamily: fonts.sans, fontSize: 14, color: colors.ink },
  inputRow: { flexDirection: "row", gap: space.sm },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.rule,
    borderRadius: 10,
    backgroundColor: colors.card,
    paddingHorizontal: 12,
    fontFamily: fonts.mono,
    fontSize: 15,
    color: colors.ink,
  },
  inputError: { borderColor: colors.accent },
  inputHint: { fontFamily: fonts.sans, fontSize: 13, color: colors.accent },
  coords: { fontFamily: fonts.mono, fontSize: 12, color: colors.inkFaint, marginTop: space.md },
});
