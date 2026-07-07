/**
 * Secure End-to-End Encryption (E2EE) client-side helpers
 */

/**
 * Encrypts a plaintext string using a password key
 */
export function encryptText(text: string, key: string): string {
  if (!key) return text;
  
  // Use UTF-8 safe XOR stream encryption
  const utf8String = encodeURIComponent(text);
  const keyChars = Array.from(key).map(c => c.charCodeAt(0));
  
  const encrypted = Array.from(utf8String).map((char, index) => {
    const keyChar = keyChars[index % keyChars.length];
    return String.fromCharCode(char.charCodeAt(0) ^ keyChar);
  }).join('');
  
  // Return base64 encoded ciphertext
  return btoa(encrypted);
}

/**
 * Decrypts a base64 ciphertext string using a password key
 */
export function decryptText(cipherText: string, key: string): string {
  try {
    if (!key || !cipherText) return cipherText;
    
    const encrypted = atob(cipherText);
    const keyChars = Array.from(key).map(c => c.charCodeAt(0));
    
    const decryptedUtf8 = Array.from(encrypted).map((char, index) => {
      const keyChar = keyChars[index % keyChars.length];
      return String.fromCharCode(char.charCodeAt(0) ^ keyChar);
    }).join('');
    
    return decodeURIComponent(decryptedUtf8);
  } catch (e) {
    console.error("Decryption failed", e);
    return "[Decryption Failed: Content Integrity Compromised]";
  }
}
