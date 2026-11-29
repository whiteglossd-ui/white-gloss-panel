import {randomInt} from 'node:crypto';

// 54 gut lesbare Zeichen: ohne 0/O/o/Q, 1/l/I und g (wegen 9), damit Kunden das Passwort
// fehlerfrei vom Handy abtippen können. 54^7 ≈ 1,3 Billionen Kombinationen; der
// Login ist pro E-Mail und Anschluss stündlich begrenzt (customer-auth.mjs rate()).
export const CUSTOMER_PASSWORD_ALPHABET='ABCDEFGHJKLMNPRSTUVWXYZabcdefhijkmnpqrstuvwxyz23456789';
export const CUSTOMER_PASSWORD_LENGTH=7;

/** Kryptografisch sicherer Zufall (randomInt nutzt CSPRNG ohne Modulo-Verzerrung). */
export function generateCustomerPassword(){
  for(;;){
    let value='';
    for(let index=0;index<CUSTOMER_PASSWORD_LENGTH;index++)value+=CUSTOMER_PASSWORD_ALPHABET[randomInt(CUSTOMER_PASSWORD_ALPHABET.length)];
    // Mindestens ein Buchstabe und eine Ziffer, damit es für Kunden wie ein Passwort aussieht.
    if(/[A-Za-z]/.test(value)&&/[2-9]/.test(value))return value;
  }
}
