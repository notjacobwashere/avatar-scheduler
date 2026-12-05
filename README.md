# AvatarScheduler

AvatarScheduler is a Vencord userplugin by **notjacobwashere** for scheduling changes to your main Discord avatar.

## Use

1. Open **User Settings → Vencord → Plugins → AvatarScheduler → gear → Open avatar queue**.
2. Choose a PNG, JPEG, or WebP image. Drag the image to reposition it and use the zoom slider to frame it. The circle shows what will be visible in Discord. You can also focus the preview and use the arrow keys.
3. Pick a date in the calendar. New avatars start at **12:00 AM** local time. Highlighted days already have queued avatars. Adjust the time if needed and select **Queue avatar**.
4. Hover over a thumbnail to see its schedule. Click it to select **Save time** or **Remove**.

The crop is saved as a static 512 × 512 PNG. The queue is local to this client and Discord account. Discord must be open, online, and signed into that account for changes to happen on time. If multiple avatars are already due when the scheduler catches up, it applies the avatar with the latest scheduled time and skips the earlier ones. If two avatars have the same time, the one queued or rescheduled last wins. Future avatars stay queued. Failed uploads stay in the queue so you can reschedule or remove them.

## Install from source

Copy the entire `avatarScheduler` folder into `src/userplugins` in your Vencord source checkout. Build and inject Vencord using your usual workflow, restart Discord, then enable **AvatarScheduler** in **Vencord → Plugins**. Keep any existing custom plugins in that same checkout when rebuilding.

[Official Vencord custom plugin instructions](https://docs.vencord.dev/installing/custom-plugins/)


## Windows installer

The unsigned Setup EXE supports an installed Windows Discord Desktop Vencord build at **d07030c**. It needs the corresponding Vencord source checkout, Git, Node.js, pnpm, and dependencies already installed with `pnpm install`. If you use other custom plugins, put their exact current source in the same checkout before running setup.

1. Quit Discord from its tray menu.
2. Run the installer and choose your Vencord **source folder**.
3. Start Discord and enable **AvatarScheduler** in **Vencord → Plugins**.

Setup builds locally. It checks that the checkout preserves the installed custom plugin sources, backs up the affected renderer files, and leaves Vencord settings alone. To undo it, quit Discord and copy the five files from the printed `AvatarScheduler-backup-…` folder back into `%APPDATA%\Vencord\dist`.

For newer Vencord revisions, use the source instructions above and verify the plugin against your client.

