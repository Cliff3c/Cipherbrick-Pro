// js/modules/permissions.js

export async function ensureMicPermission() {
  // Trigger the browser's permission prompt
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(t => t.stop());
    return true;
  } catch (e) {
    console.error('Web mic permission failed:', e);
    return false;
  }
}
