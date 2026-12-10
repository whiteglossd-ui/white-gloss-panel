export const taxFields={
  legalForm:['Rechtsform',{
    SOLE_PROPRIETOR:'Einzelunternehmen',
    PARTNERSHIP:'Personengesellschaft',
    GBR:'Gesellschaft bürgerlichen Rechts (GbR)',
    OHG:'Offene Handelsgesellschaft (OHG)',
    KG:'Kommanditgesellschaft (KG)',
    CORPORATION:'Kapitalgesellschaft',
    GMBH:'GmbH',
    UG:'UG (haftungsbeschränkt)',
    FREELANCER:'Freiberuflich'
  }],
  profitMethod:['Gewinnermittlung',{
    EUR:'Einnahmenüberschussrechnung (EÜR)',
    CASH_BASIS:'Einnahmenüberschussrechnung (EÜR)',
    BALANCE_SHEET:'Bilanzierung',
    ACCRUAL:'Bilanzierung'
  }],
  vatRegime:['Umsatzsteuer',{
    REGULAR:'Regelbesteuerung',
    STANDARD:'Regelbesteuerung',
    SMALL_BUSINESS:'Kleinunternehmerregelung',
    EXEMPT:'Umsatzsteuerbefreit'
  }],
  vatTiming:['Versteuerungsart',{
    IST:'Ist-Versteuerung',
    CASH:'Ist-Versteuerung',
    SOLL:'Soll-Versteuerung',
    ACCRUAL:'Soll-Versteuerung'
  }],
  vatPeriod:['Voranmeldezeitraum',{
    MONTHLY:'Monatlich',
    QUARTERLY:'Vierteljährlich',
    ANNUAL:'Jährlich',
    NONE:'Keine Voranmeldung'
  }],
  vatTimingEvidence:['Nachweis',{
    USER_CONFIRMED_OFFICIAL_EVIDENCE_PENDING:'Bestätigt · amtlicher Nachweis ausstehend',
    OFFICIAL_EVIDENCE_VERIFIED:'Amtlicher Nachweis geprüft',
    CONFIRMED:'Bestätigt',
    PENDING:'Ausstehend',
    UNCONFIRMED:'Noch ungeklärt'
  }]
};
export const taxLabel=(key,value)=>taxFields[key]?.[1]?.[value]??'Bitte prüfen';
