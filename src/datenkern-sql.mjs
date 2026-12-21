// SQL-Bausteine für die Prüfregeln des Datenkerns (Etappe 2A/2B). Reine Texthelfer ohne Abhängigkeiten.
// Eigene Datei, damit Preis- und Inhalte-Schema dieselben Regeln nutzen, ohne sich gegenseitig zu importieren.

export const list=values=>values.map(value=>`'${value}'`).join(',');
export const TIME_GLOB=`'[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'`;
export const idCheck=column=>`typeof(${column})='text' AND length(${column}) BETWEEN 1 AND 80 AND substr(${column},1,1) GLOB '[a-z0-9]' AND ${column} NOT GLOB '*[^a-z0-9:_-]*'`;
export const int=(column,min,max)=>`typeof(${column})='integer' AND ${column} BETWEEN ${min} AND ${max}`;
export const bool=column=>`typeof(${column})='integer' AND ${column} IN (0,1)`;
export const text=(column,min,max)=>`typeof(${column})='text' AND length(trim(${column})) BETWEEN ${min} AND ${max}`;
export const label=column=>text(column,1,120);
export const jsonOf=(column,type)=>`typeof(${column})='text' AND json_valid(${column}) AND json_type(${column})='${type}'`;
export const optional=(column,check)=>`${column} IS NULL OR (${check})`;
export const note=column=>optional(column,`typeof(${column})='text' AND length(${column})<=500`);
/** Seitenpfad: beginnt mit „/“, nur a–z, 0–9, „-“ und „/“, kein doppelter und kein abschließender „/“. Feinprüfung im Code. */
export const pathCheck=column=>`typeof(${column})='text' AND length(${column}) BETWEEN 1 AND 120 AND ${column} GLOB '/*' AND ${column} NOT GLOB '*[^a-z0-9/-]*' AND ${column} NOT GLOB '*//*' AND (${column}='/' OR ${column} NOT GLOB '*/')`;
