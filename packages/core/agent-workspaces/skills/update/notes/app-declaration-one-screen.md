# One desktop screen per app

Breaking: yes
Areas: app, home

## What changed

An app now declares one desktop screen, phone screens, conversation components
and plugin contributions. A release sealed with declaration 6.x stays stopped
until the app is released again. Preview phone screens with their
`phone_screens` key and the person’s reference phone.

Plugins using contract 1.x stay off until migrated to contract 2.0.0 and
approved again.

## What to do

Hand off the migration to the agent in each affected app workspace. Ask them to
read `declaration-7.0.0.md` from `migrate-sdk`, update the app’s source and SDK
pins, then prepare and activate a new release.

For an affected plugin, read `plugin-2.0.0.md` and follow `write-plugin`.
