import type { VoiceExample } from "@reply/shared/domain";

// A successful deletion can lose its response. Re-read before showing a stale
// list or asking the user to repeat an operation that already succeeded.
export async function deleteVoiceWithRecovery(id:string, remove:()=>Promise<VoiceExample[]>, list:()=>Promise<VoiceExample[]>) {
  try { return await remove(); }
  catch (error) {
    try { const current=await list(); if(!current.some(item=>item.id===id))return current; } catch { /* retain original failure */ }
    throw error;
  }
}
