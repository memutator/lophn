// Words only the mobile app shows: the phone carrying files between the person's computers (Settings). Keys start
// with `mobile.`.
export const mobileCarry = {
  "mobile.carry.heading": "Between your computers",
  "mobile.carry.label.holding": "Carrying now",
  "mobile.carry.value.holding":
    "{files, plural, one {# file} other {# files}} · {size}",
  "mobile.carry.label.limit": "Over mobile data, carry files up to",
  "mobile.carry.limit.small": "256 KB",
  "mobile.carry.limit.medium": "1 MB",
  "mobile.carry.limit.large": "8 MB",
  "mobile.carry.limit.any": "Any size",
  "mobile.carry.note":
    "Your phone takes what one of your computers made to the others it meets, while lophn is open here and when a computer wakes it. Bigger files wait for Wi-Fi.",
  "mobile.carry.label.woken": "Last carried with lophn closed",
  "mobile.carry.value.woken": "{at, date, short} {at, time, short}",
  "mobile.carry.label.ready-for": "Ready to deliver to {computer}",
  "mobile.carry.label.held-from": "Held from {computer}",
  "mobile.carry.host.keep-running": "Keep running",
  "mobile.carry.host.keep-running-sub":
    "Start at login and stay reachable when windows close",
  "mobile.carry.host.prevent-sleep": "Prevent sleep while running",
  "mobile.carry.host.act-as-hub": "Act as hub",
  "mobile.carry.host.act-as-hub-sub":
    "Hold files and sync data for offline computers",
  "mobile.carry.host.hub-listening": "Hub listening on port {port}",
  "mobile.carry.host.hub-not-listening": "Hub waiting for listener",
  "mobile.carry.host.offline-note":
    "Connect to {computer} to change Keep running or Hub settings.",
} as const;
