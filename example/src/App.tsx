import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { runSelfTest, type Result } from './selfTest';

// Survives remounts, because Node.js can only be started once.
let results: Result[] = [];
let finished: Promise<void> | undefined;

export default function App() {
  const [, setUpdates] = useState(0);
  const [status, setStatus] = useState('Running');

  useEffect(() => {
    finished ??= runSelfTest((result) => {
      results = [...results, result];
      setUpdates((count) => count + 1);
    });
    finished.then(
      () => setStatus('Finished'),
      (error) => setStatus(String(error))
    );
  }, []);

  const failures = results.filter(({ ok }) => !ok).length;
  return (
    <View style={styles.container}>
      <Text style={styles.title}>
        {status}: {results.length - failures} passed, {failures} failed
      </Text>
      <ScrollView>
        {results.map(({ name, ok, detail }) => (
          <View key={name} style={styles.row}>
            <Text style={ok ? styles.passed : styles.failed}>
              {ok ? '✓' : '✗'} {name}
            </Text>
            {detail !== '' && <Text style={styles.detail}>{detail}</Text>}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: 72,
    paddingHorizontal: 20,
    backgroundColor: 'white',
  },
  title: { fontSize: 18, fontWeight: 'bold', marginBottom: 12, color: 'black' },
  row: { paddingVertical: 4 },
  passed: { color: 'green' },
  failed: { color: 'crimson' },
  detail: { color: 'dimgray', fontSize: 12 },
});
