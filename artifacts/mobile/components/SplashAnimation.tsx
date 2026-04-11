import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

interface SplashAnimationProps {
  onComplete: () => void;
}

export default function SplashAnimation({ onComplete }: SplashAnimationProps) {
  const containerOpacity = useRef(new Animated.Value(1)).current;

  const blobTopOpacity = useRef(new Animated.Value(0)).current;
  const blobBottomOpacity = useRef(new Animated.Value(0)).current;

  const fTranslateY = useRef(new Animated.Value(40)).current;
  const fOpacity = useRef(new Animated.Value(0)).current;

  const cTranslateY = useRef(new Animated.Value(40)).current;
  const cOpacity = useRef(new Animated.Value(0)).current;

  const taglineOpacity = useRef(new Animated.Value(0)).current;

  const line1ScaleX = useRef(new Animated.Value(0)).current;
  const line2ScaleX = useRef(new Animated.Value(0)).current;

  const dotsOpacity = useRef(new Animated.Value(0)).current;
  const dot1Pulse = useRef(new Animated.Value(0.4)).current;
  const dot2Pulse = useRef(new Animated.Value(0.4)).current;
  const dot3Pulse = useRef(new Animated.Value(0.4)).current;

  const dotPulseLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const easeOut = Easing.out(Easing.cubic);

    const timing = (
      value: Animated.Value,
      toValue: number,
      duration: number,
      delay = 0,
      easing = easeOut
    ) =>
      Animated.timing(value, {
        toValue,
        duration,
        delay,
        easing,
        useNativeDriver: true,
      });

    const makePulse = (dot: Animated.Value, staggerDelay: number) =>
      Animated.loop(
        Animated.sequence([
          timing(dot, 1, 280, staggerDelay, Easing.inOut(Easing.ease)),
          timing(dot, 0.4, 280, 0, Easing.inOut(Easing.ease)),
        ])
      );

    const mainSequence = Animated.sequence([
      Animated.parallel([
        timing(blobTopOpacity, 1, 300, 0),
        timing(blobBottomOpacity, 1, 300, 80),
      ]),
      Animated.parallel([
        timing(fOpacity, 1, 280, 0),
        timing(fTranslateY, 0, 280, 0),
      ]),
      Animated.parallel([
        timing(cOpacity, 1, 280, 0),
        timing(cTranslateY, 0, 280, 0),
      ]),
      timing(taglineOpacity, 1, 250, 0),
      Animated.parallel([
        timing(line1ScaleX, 1, 250, 0),
        timing(line2ScaleX, 1, 250, 60),
      ]),
      timing(dotsOpacity, 1, 200, 0),
    ]);

    mainSequence.start(() => {
      const pulseLoop = Animated.parallel([
        makePulse(dot1Pulse, 0),
        makePulse(dot2Pulse, 150),
        makePulse(dot3Pulse, 300),
      ]);
      dotPulseLoopRef.current = pulseLoop;
      pulseLoop.start();

      timeoutRef.current = setTimeout(() => {
        if (dotPulseLoopRef.current) {
          dotPulseLoopRef.current.stop();
        }
        Animated.timing(containerOpacity, {
          toValue: 0,
          duration: 300,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }).start(() => {
          onComplete();
        });
      }, 500);
    });

    return () => {
      if (dotPulseLoopRef.current) {
        dotPulseLoopRef.current.stop();
      }
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  return (
    <Animated.View style={[styles.container, { opacity: containerOpacity }]}>
      <Animated.View style={[styles.blobTop, { opacity: blobTopOpacity }]} />
      <Animated.View style={[styles.blobBottom, { opacity: blobBottomOpacity }]} />

      <View style={styles.centerContent}>
        <View style={styles.lettersRow}>
          <Animated.Text
            style={[
              styles.letter,
              styles.letterF,
              { opacity: fOpacity, transform: [{ translateY: fTranslateY }] },
            ]}
          >
            F
          </Animated.Text>
          <Animated.Text
            style={[
              styles.letter,
              styles.letterC,
              { opacity: cOpacity, transform: [{ translateY: cTranslateY }] },
            ]}
          >
            C
          </Animated.Text>
        </View>

        <Animated.Text style={[styles.tagline, { opacity: taglineOpacity }]}>
          KNOW THE GAME. OWN THE CONVERSATION.
        </Animated.Text>
      </View>

      <View style={styles.linesContainer}>
        <View style={[styles.lineWrapper, styles.lineIndigoWrapper]}>
          <Animated.View
            style={[styles.line, styles.lineIndigo, { transform: [{ scaleX: line2ScaleX }] }]}
          />
        </View>
        <View style={[styles.lineWrapper, styles.lineCoralWrapper]}>
          <Animated.View
            style={[styles.line, styles.lineCoral, { transform: [{ scaleX: line1ScaleX }] }]}
          />
        </View>
      </View>

      <Animated.View style={[styles.dotsContainer, { opacity: dotsOpacity }]}>
        <Animated.View style={[styles.dot, { opacity: dot1Pulse }]} />
        <Animated.View style={[styles.dot, { opacity: dot2Pulse }]} />
        <Animated.View style={[styles.dot, { opacity: dot3Pulse }]} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "#1A1730",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 100,
  },
  blobTop: {
    position: "absolute",
    top: -80,
    left: -80,
    width: 320,
    height: 320,
    borderRadius: 9999,
    backgroundColor: "rgba(79, 70, 229, 0.25)",
  },
  blobBottom: {
    position: "absolute",
    bottom: -60,
    right: -60,
    width: 280,
    height: 280,
    borderRadius: 9999,
    backgroundColor: "rgba(242, 78, 30, 0.20)",
  },
  centerContent: {
    alignItems: "center",
    gap: 20,
    flex: 1,
    justifyContent: "center",
  },
  lettersRow: {
    flexDirection: "row",
    gap: 8,
  },
  letter: {
    fontSize: 96,
    fontFamily: "SansitaSwashed_700Bold",
    lineHeight: 108,
  },
  letterF: {
    color: "#FFFFFF",
  },
  letterC: {
    color: "#F24E1E",
  },
  tagline: {
    color: "rgba(99, 102, 241, 0.9)",
    fontSize: 10,
    fontFamily: "Inter_400Regular",
    letterSpacing: 2.5,
    textAlign: "center",
    paddingHorizontal: 20,
  },
  linesContainer: {
    width: "100%",
    paddingHorizontal: 32,
    gap: 6,
    marginBottom: 48,
  },
  lineWrapper: {
    overflow: "hidden",
    height: 2,
  },
  lineCoralWrapper: {
    width: "70%",
  },
  lineIndigoWrapper: {
    width: "45%",
  },
  line: {
    height: 2,
    borderRadius: 1,
    width: "100%",
  },
  lineCoral: {
    backgroundColor: "#F24E1E",
  },
  lineIndigo: {
    backgroundColor: "#4F46E5",
  },
  dotsContainer: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 48,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(255,255,255,0.85)",
  },
});
