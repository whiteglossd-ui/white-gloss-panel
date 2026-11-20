import React, { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Button, Linking, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { calculateDilution } from '../public/dilution.js';
import { destination, panelUrl } from './navigation.mjs';

function Calculator() {
  const [water, setWater] = useState('10');
  const [amount, setAmount] = useState('1000');
  let result;
  try {
    const mix = calculateDilution({waterParts: water, total: amount, unit: 'ml'});
    const format = value => value.toLocaleString('de-DE', {maximumFractionDigits: value < 1 ? 4 : 2});
    result = format(mix.concentrateMl) + ' ml Konzentrat + ' + format(mix.waterMl) + ' ml Wasser';
  } catch (error) {
    result = error.message;
  }
  return <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
    <Text accessibilityRole="header" style={styles.heading}>Mischrechner</Text>
    <Text>Wasserteile je Teil Konzentrat</Text>
    <TextInput accessibilityLabel="Wasserteile je Teil Konzentrat" style={styles.input} keyboardType="decimal-pad" value={water} onChangeText={setWater}/>
    <Text>Fertige Mischung in ml</Text>
    <TextInput accessibilityLabel="Fertige Mischung in Millilitern" style={styles.input} keyboardType="decimal-pad" value={amount} onChangeText={setAmount}/>
    <Text accessibilityLiveRegion="polite" style={styles.result}>{result}</Text>
  </ScrollView>;
}

function Panel() {
  const browser = useRef(null);
  const canGoBack = useRef(false);
  const [calculator, setCalculator] = useState(false);
  const [source, setSource] = useState({uri: panelUrl});
  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (calculator) setCalculator(false);
      else if (canGoBack.current) browser.current?.goBack();
      else return false;
      return true;
    });
    return () => handler.remove();
  }, [calculator]);

  function openExternal(url) {
    Linking.openURL(url).catch(() => Alert.alert('Der Link konnte nicht geöffnet werden.'));
  }
  function allowRequest({url}) {
    const route = destination(url);
    if (route === 'external') openExternal(url);
    return route === 'panel';
  }
  return <SafeAreaView style={styles.page}>
    <StatusBar barStyle="dark-content" />
    <View style={[styles.panel, calculator && styles.hidden]}>
      <WebView ref={browser} source={source} originWhitelist={['*']}
        onShouldStartLoadWithRequest={allowRequest}
        onOpenWindow={({nativeEvent: {targetUrl}}) => {
          if (destination(targetUrl) === 'panel') setSource({uri: targetUrl});
          else if (destination(targetUrl) === 'external') openExternal(targetUrl);
        }}
        allowsBackForwardNavigationGestures mixedContentMode="never"
        allowFileAccess={false} thirdPartyCookiesEnabled={false}
        onNavigationStateChange={state => { canGoBack.current = state.canGoBack; }}
        renderError={() => <View style={styles.form}>
          <Text style={styles.heading}>Panel nicht erreichbar</Text>
          <Text>Prüfe deine Internetverbindung. Der Mischrechner funktioniert auch offline.</Text>
          <Button title="Erneut laden" onPress={() => browser.current?.reload()}/>
        </View>}/>
    </View>
    {calculator && <Calculator/>}
    <View style={styles.footer}>
      <Button title={calculator ? 'Zurück zum Panel' : 'Mischrechner öffnen'} onPress={() => setCalculator(!calculator)}/>
    </View>
  </SafeAreaView>;
}

export default function App() {
  return <SafeAreaProvider><Panel/></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  page: {flex: 1, backgroundColor: 'white'},
  panel: {flex: 1},
  hidden: {display: 'none'},
  footer: {borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#acb1b5', padding: 6},
  form: {padding: 24, gap: 14},
  heading: {fontSize: 25, fontWeight: '600'},
  result: {fontSize: 20, fontWeight: '500'},
  input: {borderWidth: 1, borderColor: '#747a80', borderRadius: 6, padding: 12, fontSize: 18}
});
