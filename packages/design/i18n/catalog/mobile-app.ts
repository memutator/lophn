// Words only the mobile app shows: the mobile app frame: start and pairing, sidebar, computers, settings. A sentence the desktop already has is not repeated here;
// the mobile screen uses the desktop key. Keys start with `mobile.`.
export const mobileApp = {
  "mobile.age.days": "{count}d",
  "mobile.age.hours": "{count}h",
  "mobile.age.minutes": "{count}m",
  "mobile.age.now": "now",
  "mobile.computer.button.pair-another": "Pair another computer",
  "mobile.computer.button.remove": "Remove this phone from my devices",
  "mobile.computer.button.use-computer-name": "Use the computer’s name",
  "mobile.computer.filter.all": "All computers",
  "mobile.computer.filter.connected": "{connected} of {count} connected",
  "mobile.computer.heading.computers": "Computers",
  "mobile.computer.heading.connection": "Connection",
  "mobile.computer.heading.on-phone": "On this phone",
  "mobile.computer.heading.setup": "Set up",
  "mobile.computer.heading.remove-confirm":
    "Remove this phone from your devices?",
  "mobile.computer.label.announced-name": "Calls itself {name}",
  "mobile.computer.label.home-on": "Home · {computer}",
  "mobile.computer.label.key": "Key",
  "mobile.computer.label.path": "Path",
  "mobile.computer.label.shown-as": "Shown as",
  "mobile.computer.label.status": "Status",
  "mobile.computer.label.version": "Version",
  "mobile.computer.note.disputed": "Pair again with a computer you trust.",
  "mobile.computer.note.relay":
    "The relay only passes sealed messages along. It cannot read them.",
  "mobile.computer.note.remove":
    "Every computer stops reaching this phone, and this phone forgets them all. To use them again, join with a new invite from one of your computers.",
  "mobile.computer.path.direct": "Same network",
  "mobile.computer.path.relay": "Through the relay",
  "mobile.computer.status.connecting": "Connecting…",
  "mobile.computer.status.direct": "Connected · same network",
  "mobile.computer.status.offline": "Offline",
  "mobile.computer.status.relay": "Connected · through the relay",
  "mobile.computer.status.revoked": "Removed by the computer",
  "mobile.frame.label.brand": "lophn",
  "mobile.frame.label.sessions": "Sessions",
  "mobile.offline.note":
    "This is what was last read. Changes wait until it is back.",
  "mobile.offline.note-connecting":
    "The connection is opening. Sessions and apps show up as soon as it is ready.",
  "mobile.offline.title": "{name} is offline",
  "mobile.offline.title-connecting": "Connecting to {name}…",
  "mobile.providers.label.both": "With a code, in any browser",
  "mobile.providers.label.on-computer": "Sign in on {computer}",
  "mobile.providers.label.sign-in-browser": "In your phone’s browser",
  "mobile.providers.note.lead":
    "A provider is a service you connect with one key or sign-in. Custom providers and disconnecting are on the computer.",
  "mobile.settings.button.copy-remote-log": "Copy remote connection log",
  "mobile.settings.button.gallery": "UI kit gallery",
  "mobile.settings.heading.about": "About",
  "mobile.settings.heading.phone": "This phone",
  "mobile.settings.heading.preview": "Preview",
  "mobile.settings.label.app": "lophn for phone",
  "mobile.settings.label.theme": "Theme",
  "mobile.settings.note.appearance":
    "Colors and fonts follow lophn. The theme you picked on a computer stays on that computer.",
  "mobile.settings.note.phone-name":
    "Computers show this name for your phone. Renaming the phone on a computer changes it everywhere until you change it here.",
  "mobile.settings.notice.empty-remote-log": "No remote connection log yet.",
  "mobile.setup.button.open-page": "Open the page",
  "mobile.setup.label.code": "Code",
  "mobile.setup.notice.code-waiting":
    "Enter the code on the page, then come back.",
  "mobile.setup.notice.handoff-waiting":
    "Open the page and finish signing in. When your browser redirects to a localhost page that can’t load, copy the full URL from the address bar and paste it below.",
  "mobile.setup.notice.not-allowed":
    "{computer} doesn’t let this phone change its settings. To allow it, turn on “Allow controlling this computer” for this phone in Settings › My computers on that computer.",
  "mobile.start.button.continue": "Continue",
  "mobile.start.button.enter-code": "Paste the invite instead",
  "mobile.start.button.flashlight": "Flashlight",
  "mobile.start.button.pair": "Pair",
  "mobile.start.button.scan": "Scan the code",
  "mobile.start.button.scan-again": "Scan again",
  "mobile.start.button.scan-different": "Scan a different code",
  "mobile.start.error.computer-invite":
    "This invite adds a computer. On your computer, choose Invite a phone to get an invite for this phone.",
  "mobile.start.error.not-a-code": "This is not a lophn invite.",
  "mobile.start.heading.enter-code": "Paste the invite",
  "mobile.start.heading.expired": "This code has expired",
  "mobile.start.heading.paired": "Paired with {name}",
  "mobile.start.heading.pairing": "Pairing with {name}",
  "mobile.start.heading.scan": "Scan the code on your computer",
  "mobile.start.heading.unreachable": "Cannot reach {name}",
  "mobile.start.heading.welcome": "lophn on your phone",
  "mobile.start.intro.expired":
    "An invite works once and lasts 30 minutes. Choose New invite in Settings › My computers on your computer and scan again.",
  "mobile.start.intro.paired":
    "This phone now shows under Settings › My computers on that computer. You can remove it from either side.",
  "mobile.start.intro.unreachable":
    "The code is fine but the connection did not open. Check that lophn is running on the computer and that it is online.",
  "mobile.start.intro.welcome":
    "Use your apps, talk to your agents and answer what they ask, wherever you are.",
  "mobile.start.label.scan-path": "Settings › My computers › Invite a phone",
  "mobile.start.label.settings-remote": "Settings › My computers",
  "mobile.start.note.encrypted":
    "End-to-end encrypted. Only this phone and your computer can read what passes between them.",
  "mobile.start.note.enter-code":
    "Under the QR code on your computer choose {button}, copy it and paste it here. An invite works once, for 30 minutes.",
  "mobile.start.notice.no-camera":
    "lophn can’t use the camera. Allow it in the phone’s settings, or enter the code instead.",
  "mobile.start.step.add": "Choose {button} and scan the code it shows",
  "mobile.start.step.open": "Open lophn on your computer",
  "mobile.start.step.settings": "Go to {place}",
  "mobile.start.step.code-accepted": "Code accepted",
  "mobile.start.step.keys-exchanged": "Keys exchanged",
  "mobile.start.step.opening": "Opening the connection…",
} as const;
