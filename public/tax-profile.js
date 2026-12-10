export const taxFields={
  legalForm:['Rechtsform',{SOLE_PROPRIETOR:'Einzelunternehmen',PARTNERSHIP:'Personengesellschaft',CORPORATION:'Kapitalgesellschaft'}],
  profitMethod:['Gewinnermittlung',{EUR:'Einnahmenüberschussrechnung (EÜR)',BALANCE_SHEET:'Bilanzierung'}],
  vatRegime:['Umsatzsteuer',{REGULAR:'Regelbesteuerung',SMALL_BUSINESS:'Kleinunternehmerregelung'}],
  vatTiming:['Versteuerungsart',{IST:'Ist-Versteuerung',SOLL:'Soll-Versteuerung'}],
  vatTimingEvidence:['Nachweis',{USER_CONFIRMED_OFFICIAL_EVIDENCE_PENDING:'Bestätigt · amtlicher Nachweis ausstehend',UNCONFIRMED:'Noch ungeklärt'}]
};
export const taxLabel=(key,value)=>taxFields[key]?.[1]?.[value]??'Bitte prüfen';
