import { z } from "zod";

// Advisory only. These labels describe simulated prompts and never perform login.
const notices = {
  sms_prompt: "check_messages",
  device_prompt: "confirm_on_device",
  email_prompt: "check_email",
  human_prompt: "ask_for_help",
};
export const prompt = z.enum(Object.keys(notices));
export const profile = z.array(prompt).min(1).max(4);

export function suggest(profile, observed) {
  const match = profile?.prompts.find(kind => observed.includes(kind));
  return match ? notices[match] : "ask_for_help";
}
