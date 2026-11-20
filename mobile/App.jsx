import React, { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Button, Linking, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { calculateDilution } from '../public/dilution.js';
import Constants from 'expo-constants';
import { destination } from './navigation.mjs';
import { ladeAnbindungen, panelAdresse } from './anbindungen/registry.mjs';

const company = Constants.expoConfig.extra.company;
const { panelUrl } = company;

// Anbindungen kommen aus dem Firmenprofil und wurden beim Build geprüft.
// Schlägt das Lesen fehl, startet die App ohne Anbindungen statt abzustürzen.
let anbindungen = [];
try {
  anbindungen = ladeAnbindungen(company);
} catch {
  anbindungen = [];
}
const buchung = anbindungen.find(eintrag => eintrag.art === 'buchung');
const seiten = anbindungen.filter(eintrag => eintrag.art === 'panel-seite');
const links = anbindungen.filter(eintrag => eintrag.art === 'externer-link');

const rgb = company.background.match(/[0-9a-f]{2}/gi).map(channel => parseInt(channel, 16));
const lightBackground = rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 > 150;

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
    <Text style={styles.label}>Wasserteile je Teil Konzentrat</Text>
    <TextInput accessibilityLabel="Wasserteile je Teil Konzentrat" style={styles.input} keyboardType="decimal-pad" value={water} onChangeText={setWater}/>
    <Text style={styles.label}>Fertige Mischung in ml</Text>
    <TextInput accessibilityLabel="Fertige Mischung in Millilitern" style={styles.input} keyboardType="decimal-pad" value={amount} onChangeText={setAmount}/>
    <Text accessibilityLiveRegion="polite" style={styles.result}>{result}</Text>
  </ScrollView>;
}

function Schritt({nummer, schritt, erledigt, schrittUmschalten, oeffneSchrittZiel}) {
  return <View style={styles.schritt}>
    <Text style={styles.schrittTitel}>{nummer}. {schritt.titel}{erledigt ? ' ✓' : ''}</Text>
    {!!schritt.beschreibung && <Text style={styles.label}>{schritt.beschreibung}</Text>}
    <View style={styles.reihe}>
      {!!schritt.ziel && <View style={styles.knopf}>
        <Button color={company.accent} title="Öffnen" onPress={() => oeffneSchrittZiel(schritt.ziel)}/>
      </View>}
      <View style={styles.knopf}>
        <Button color={company.accent} title={erledigt ? 'Doch offen' : 'Erledigt'} onPress={schrittUmschalten}/>
      </View>
    </View>
  </View>;
}

function Anbindungen({erledigt, schrittUmschalten, oeffnePanelSeite, openExternal}) {
  function oeffneSchrittZiel(ziel) {
    if (ziel.startsWith('/')) oeffnePanelSeite(ziel);
    else openExternal(ziel);
  }
  if (!anbindungen.length) {
    return <ScrollView contentContainerStyle={styles.form}>
      <Text accessibilityRole="header" style={styles.heading}>Anbindungen</Text>
      <Text style={styles.label}>Für diese Firma ist noch keine Anbindung eingerichtet. Anbindungen stehen in der profil.json der Firma, die Anleitung liegt unter mobile/anbindungen/README.md.</Text>
    </ScrollView>;
  }
  return <ScrollView contentContainerStyle={styles.form}>
    <Text accessibilityRole="header" style={styles.heading}>Anbindungen</Text>
    {!!buchung && <View style={styles.karte}>
      <Text style={styles.kartenTitel}>{buchung.titel}</Text>
      <Text style={styles.label}>{buchung.beschreibung}</Text>
      {buchung.schritte.map((schritt, index) => <Schritt key={schritt.id} nummer={index + 1} schritt={schritt}
        erledigt={!!erledigt[schritt.id]} schrittUmschalten={() => schrittUmschalten(schritt.id)} oeffneSchrittZiel={oeffneSchrittZiel}/>)}
    </View>}
    {seiten.map(eintrag => <View key={eintrag.id} style={styles.karte}>
      <Text style={styles.kartenTitel}>{eintrag.titel}</Text>
      <Text style={styles.label}>{eintrag.beschreibung}</Text>
      <Button color={company.accent} title="In der App öffnen" onPress={() => oeffnePanelSeite(eintrag.ziel)}/>
    </View>)}
    {links.map(eintrag => <View key={eintrag.id} style={styles.karte}>
      <Text style={styles.kartenTitel}>{eintrag.titel}</Text>
      <Text style={styles.label}>{eintrag.beschreibung}</Text>
      <Button color={company.accent} title="Extern öffnen" onPress={() => openExternal(eintrag.ziel)}/>
    </View>)}
  </ScrollView>;
}

function Panel() {
  const browser = useRef(null);
  const canGoBack = useRef(false);
  const [ansicht, setAnsicht] = useState('panel');
  const [source, setSource] = useState({uri: panelUrl});
  const [erledigt, setErledigt] = useState({});
  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (ansicht !== 'panel') setAnsicht('panel');
      else if (canGoBack.current) browser.current?.goBack();
      else return false;
      return true;
    });
    return () => handler.remove();
  }, [ansicht]);

  function openExternal(url) {
    Linking.openURL(url).catch(() => Alert.alert('Der Link konnte nicht geöffnet werden.'));
  }
  function allowRequest({url}) {
    const route = destination(url, panelUrl);
    if (route === 'external') openExternal(url);
    return route === 'panel';
  }
  function oeffnePanelSeite(ziel) {
    setSource({uri: panelAdresse(panelUrl, ziel)});
    setAnsicht('panel');
  }
  function schrittUmschalten(id) {
    setErledigt(vorher => ({...vorher, [id]: !vorher[id]}));
  }
  return <SafeAreaView style={styles.page}>
    <StatusBar barStyle={lightBackground ? 'dark-content' : 'light-content'} />
    <View style={[styles.panel, ansicht !== 'panel' && styles.hidden]}>
      <WebView ref={browser} source={source} originWhitelist={['*']}
        onShouldStartLoadWithRequest={allowRequest}
        onOpenWindow={({nativeEvent: {targetUrl}}) => {
          if (destination(targetUrl, panelUrl) === 'panel') setSource({uri: targetUrl});
          else if (destination(targetUrl, panelUrl) === 'external') openExternal(targetUrl);
        }}
        allowsBackForwardNavigationGestures mixedContentMode="never"
        allowFileAccess={false} thirdPartyCookiesEnabled={false}
        onNavigationStateChange={state => { canGoBack.current = state.canGoBack; }}
        renderError={() => <View style={styles.form}>
          <Text style={styles.heading}>Panel nicht erreichbar</Text>
          <Text style={styles.label}>Prüfe deine Internetverbindung.{company.calculator ? ' Der Mischrechner funktioniert auch offline.' : ''}</Text>
          <Button color={company.accent} title="Erneut laden" onPress={() => browser.current?.reload()}/>
        </View>}/>
    </View>
    {ansicht === 'rechner' && <Calculator/>}
    {ansicht === 'anbindungen' && <Anbindungen erledigt={erledigt} schrittUmschalten={schrittUmschalten}
      oeffnePanelSeite={oeffnePanelSeite} openExternal={openExternal}/>}
    <View style={styles.footer}>
      <View style={styles.knopf}>
        <Button color={company.accent} title="Panel" disabled={ansicht === 'panel'} onPress={() => setAnsicht('panel')}/>
      </View>
      <View style={styles.knopf}>
        <Button color={company.accent} title="Anbindungen" disabled={ansicht === 'anbindungen'} onPress={() => setAnsicht('anbindungen')}/>
      </View>
      {company.calculator && <View style={styles.knopf}>
        <Button color={company.accent} title="Rechner" disabled={ansicht === 'rechner'} onPress={() => setAnsicht('rechner')}/>
      </View>}
    </View>
  </SafeAreaView>;
}

export default function App() {
  return <SafeAreaProvider><Panel/></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  page: {flex: 1, backgroundColor: company.background},
  panel: {flex: 1},
  hidden: {display: 'none'},
  footer: {flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#acb1b5', padding: 6, gap: 6},
  knopf: {flex: 1},
  reihe: {flexDirection: 'row', gap: 6},
  form: {padding: 24, gap: 14},
  karte: {gap: 8, borderWidth: 1, borderColor: '#747a80', borderRadius: 8, padding: 12},
  kartenTitel: {color: company.text, fontSize: 19, fontWeight: '600'},
  schritt: {gap: 6, paddingTop: 8},
  schrittTitel: {color: company.text, fontSize: 17, fontWeight: '500'},
  label: {color: company.text},
  heading: {color: company.text, fontSize: 25, fontWeight: '600'},
  result: {color: company.text, fontSize: 20, fontWeight: '500'},
  input: {color: company.text, borderWidth: 1, borderColor: '#747a80', borderRadius: 6, padding: 12, fontSize: 18}
});
