![screenshot](./docs/screenshot.png)

---

# Robot Viewer

[![Version](https://img.shields.io/badge/version-v1.3.0-blue.svg)](https://github.com/fan-ziqi/robot_viewer)
[![License](https://img.shields.io/badge/license-Apache--2.0-yellow.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-web-orange.svg)](https://github.com/fan-ziqi/robot_viewer)
[![JavaScript](https://img.shields.io/badge/language-JavaScript-f1e05a.svg)](https://github.com/fan-ziqi/robot_viewer)
[![Three.js](https://img.shields.io/badge/Three.js-0.163.0-black.svg)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/Vite-4.5.0-646cff.svg)](https://vitejs.dev/)
[![Demo](https://img.shields.io/badge/Demo-Live-brightgreen.svg)](http://viewer.robotsfan.com/)

**Robot Viewer** is a web-based 3D viewer for robot models and scenes. Built on top of [Three.js](https://threejs.org/), it provides an intuitive interface for visualizing, editing, and simulating robots directly in the browser without any installation required. This tool helps you visualize and analyze robot structures, joints, and physical properties.

**Live Demo** (All processing happens in your browser - your models never leave your device):

[![Try it now](https://img.shields.io/badge/🌐_Try_it_now-viewer.robotsfan.com-brightgreen?style=for-the-badge)](http://viewer.robotsfan.com/)

## Key Features

- **Format Support**:
  - **URDF**: Unified Robot Description Format
  - **Xacro**: ROS Xacro format with macro expansion and conditional logic support
  - **MJCF**: Mujoco XML format
  - **USD**: Universal Scene Description (partial support)
- **Robot Types**: Serial robot structures (parallel robots not currently supported)
- **Visualization Tools**: Visual/collision geometry, inertia tensors, center of mass, coordinate frames, joint axes, shadows, ground grid visibility, coordinate system orientation
- **Interactive Controls**: Drag joints in real-time, adjust model poses
- **Automatic Joint Limit Repair**: URDF/Xacro revolute and prismatic joints with `lower > upper` use swapped bounds for viewing and movement. Corrections apply to the loaded model; the source file stays unchanged.
- **Animation Editor (Experimental)**: Multi-clip dope sheet and Bézier graph editor with auto-key, multi-selection, undo/redo, play/record ranges, event and media tracks, pose snapshots, audio-reactive keys, live-input recording, autosave, and portable `.robotanim.json` projects
- **Measurement Tools**: Measure distances between joints and links with 3D visualization, display X/Y/Z axis projections and total distance, support ground height measurement
- **Code Editor**: Built-in CodeMirror editor with syntax highlighting and live preview
- **Structured URDF Editing**: Move, rotate, scale, or mirror individual visual/collision meshes; edit joint frames or motion axes, or adjust a link coordinate frame while preserving geometry and joint motion
- **Physics Simulation**: Integrated MuJoCo engine for dynamics simulation (MJCF models)
- **Scene Management**: File tree and scene graph visualization with hierarchical structure

## Getting Started

This project uses **pnpm**, but you can also use **npm** or **yarn**.

Clone the repository and install dependencies:

```bash
git clone https://github.com/fan-ziqi/robot_viewer.git
cd robot_viewer
pnpm install
```

Start the development server:

```bash
pnpm run dev
```

Build for production:

```bash
pnpm run build
```

Output will be in the `dist/` directory, including the standalone HTML at
`dist/downloads/robot-viewer-offline.html`. The website's **Help/About → Download
offline HTML** button downloads this file. Each production build regenerates it
from the same sources as the website.

### Open and switch projects

Use **Files → Add folder** for each local robot folder, or drop several folders
into the viewer together. Each folder is a separate project with its own meshes
and textures. Identically named folders get numbered labels. The first project
opens automatically. Adding another folder keeps the displayed robot in view.

Use the **Projects** tab to switch robots and **File tree** to browse the active
folder. Use **Model** to choose a description
when a project contains several. Switching back reopens its last selected model.
Use **×** beside any project to remove it from this browser session and release
its resources. Removing the displayed project opens another available project.
Files on disk are unaffected.

### Compare two URDF versions

With a URDF open, expand **Files → Compare URDFs** and pick a **Reference**.
The selector groups the imported URDFs by project. You can compare two folders
or two files in one project. Selecting **No reference** returns to single-robot
viewing. Dropping two loose URDFs together still opens them as a pair.

Both robots share a camera and initially align at their root links. If one
revision has a taller base, open **Alignment** and choose the first unchanged
link above the base as the **Primary frame**. The matching **Reference frame**
is selected automatically when the names match. You can also select either
link independently when the names differ. The viewer aligns both the position
and orientation of the frames as you pose either robot.

Use the X, Y and Z offsets (metres) to move the reference along the selected
primary frame’s axes. For example, a Z offset of `-0.05` lowers the reference
by 5 cm when that frame’s Z axis points up. Roll, pitch and yaw (degrees)
rotate the reference about its selected frame origin. **Reset alignment**
restores both root frames and zero offsets.

In **Wipe**, drag the divider to
reveal each version in its original materials. Drag a movable link on either side
to pose that robot. Choose **Overlay** and adjust **Opacity** to see the shaded
reference over the primary. **Joints → Compare poses** provides independent
sliders and numeric inputs. Enable **Link matching joints** to move compatible
same-named joints together within each robot’s limits.

### Single-file offline HTML

Run `npm run build:offline-html` to create
`build/offline/robot-viewer-1.3.0-offline.html`. Copy that one file and open it
directly in Chrome; no server, Node.js, installation or internet access is
needed on the viewing machine. The app, styles, physics engine and licenses
are embedded. Click **Offline HTML** in the lower-left corner for instructions
and built-in URDF, Xacro and MJCF sample robots.

USD is excluded from this edition. External requests and live connections are
blocked. Select the complete model folder to supply local meshes, textures and
Xacro includes. Export edited models and animations to keep portable copies;
browser autosave may depend on the HTML file's location and browser settings.
The website's Help/About panel provides a direct download of this edition.

Test the direct-file build with Node.js 22+ and Chrome:
`node tests/offline/browser-smoke.mjs build/offline/robot-viewer-1.3.0-offline.html`.
The test copies only the HTML into a new folder, opens it through `file://`,
and checks loading, physics, exports, reload and network restrictions.
Add `--site=dist` after a production build to also test the Help/About download
button and verify that it serves the same standalone HTML.

### Local offline ZIP test package (includes USD)

On Linux x64, run `npm run build:offline` to create a test ZIP under
`build/offline/`. It includes the built viewer, USD dependencies, sample models,
a loopback-only server, and the current Node.js runtime. Extract the ZIP and run
`sh start.sh` inside it; no dependency installation or internet access is needed
on a compatible Linux x64 machine. Keep the terminal open while using the viewer.
See the included `README.txt` for the manual testing steps.

The offline server blocks external assets and WebSockets through browser policy;
live connections and external website links are disabled in this test package.
It supplies the isolation headers required by USD. These restrictions apply to
the viewer, not the entire browser or computer. All robot assets must be local.
The website download button provides the standalone HTML edition; this ZIP is
an alternative test package for users who need USD support.

For a machine with Node.js already installed, build a smaller source package
with `npm run build:offline -- --source-only`. Bundling the Linux runtime needs
its license at `/usr/share/doc/nodejs/LICENSE`, or set `OFFLINE_NODE_LICENSE` to
the corresponding license file. Build dependencies and the `zip` utility must
already be installed on the build machine.

Run `npm run test:offline` for server boundary checks. With Node.js 22+, Chrome
and `unzip`, run `node tests/offline/browser-smoke.mjs <package.zip>` to test the
extracted launcher, model formats, physics and browser network restrictions.
Set `CHROME_PATH` if Chrome is not at `/usr/bin/google-chrome`.

To try structured URDF editing without external assets, load the
[`public/examples`](public/examples) folder and select
`urdf-transform-demo.urdf`.

To correct a link coordinate system (for example, to match your DH convention),
open **URDF Transform → Adjust link frame only** and select the link. Enter XYZ
translation in meters and RPY rotation in radians, relative to that link's
current coordinate frame, then click **Adjust frame only & Reload**. The mesh,
collision geometry, inertia, and physical joint axes and motion stay the
same, including the current pose. Each adjustment starts from the current frame;
the offset fields reset to zero after applying. Download the edited URDF from
the Edit panel to save it.

This uses direct matrix compensation: for frame offset `D`, the incoming joint
origin becomes `O * D`, its axis becomes `R_D^T * axis`, and visual, collision,
inertial, and outgoing joint origins become `D^-1 * T`. Link and joint names,
counts, connectivity, joint values, and limits remain unchanged. Revolute and
continuous frame translations must stay on their current rotation axis;
prismatic and fixed joints allow arbitrary translations. A root link has no
incoming joint origin, so its frame must be changed through an external base
pose. Unsupported adjustments report an error before changing the editor.

### Upload mass properties from inertia.txt

Open **Mass properties → Upload inertia.txt**, or drop a `.txt` report into the
viewer. SolidWorks mass-properties reports like `inertia_1014.txt` are supported,
including Chinese/English labels and multiple named coordinate systems. You can
inspect the report without loading a robot: filter the link list, select a record,
and view its mass, COM coordinates and full inertia matrix. Values are displayed
in kg, m and kg · m²; g, cm and mm report units are converted automatically.

With a URDF/Xacro loaded, coordinate-system names match link names exactly. The
preview checkbox applies report properties to matching links and shows their COM
markers and inertia boxes in the current pose. The panel reports matched and
unmatched records separately, with both report and matched mass totals. Imported
properties also appear in the link hover and gravity displays. The COM tensor
(`Lxx…Lzz`) is used with its reported signs, rather than the tensor about the
output origin (`Ixx…Izz`). The report coordinate systems must represent the same
local frames as the named links.

Importing changes the in-memory preview only. Unchecking the preview or clearing
the report restores the model's original properties; the URDF source and downloads
are unchanged. UTF-8, BOM-marked UTF-16 and GB18030 text exports are supported.

### Move a robot end

Load a URDF, Xacro, or MJCF robot, then click **Move end** in the Joints panel.
Select a link in the viewport, model tree, or End link list. Drag an X/Y/Z
handle, or choose **Custom** and enter a direction vector. Directions can use
the end link frame or the robot frame. **Position only** lets the end rotate;
**Position + orientation** keeps its orientation from the start of each move.
Enter a signed distance in millimeters or use the step buttons. With the canvas
focused, X/Y/Z selects an axis, arrow keys nudge, and Shift makes a nudge ten
times larger. Unreachable moves report their position or orientation error.
Open **Joint hold weights** to bias which joints the IK solver moves. The fields
form a vector in root-to-end order: 0% is free, intermediate values resist
motion, and 100% locks that joint exactly. These weights control pose editing;
they do not represent actuator torque limits.
End movement currently supports serial joint chains; closed-chain constraints
and the separate USD viewer are not supported.

### Export the current joint pose

In the **Joints** panel, click **Copy pose** to copy the current joint positions
as a vector, or **Export pose** to download `<robot-name>.pose.json` with the
model name, joint names, positions and units. Both use the joint-control order
and current unit selection: **Radian** uses radians/meters; **Degree** uses
degrees/millimeters. Fixed joints are omitted. Values are captured from the
current model without display rounding, including poses set by dragging,
**Move end**, animation or live simulation.

To restore a copied pose, select the same units, paste the vector into the joint
input field and click **Apply**. The JSON file's `positions` array can also be
pasted into that field for the same model and joint order. If clipboard access
is unavailable, **Copy pose** displays and selects the vector for manual copying.

### Adjust a joint's zero

To recalibrate a motor's zero, click **Set zero** beside its joint name (or open
**URDF Transform → Adjust joint zero**). Enter the old angle that should become
zero, in degrees, or click **Use current pose**, then **Set zero & Reload**.
For a joint limited to 0°–90°, entering 45° rotates its zero pose to the old 45°
position and changes its limits to −45°–45°. The complete attached link subtree,
including collision and inertia, follows the new joint frame. Other independent
joints retain their poses. Prismatic joints use meters; continuous joints remain
unbounded. Mimic followers retain their relationship through an updated offset;
adjust their driving joint. Download the edited URDF from the code editor to save
it. Existing animation keyframes are not recalibrated by this operation.
Try [`joint-zero-demo.urdf`](public/examples/joint-zero-demo.urdf) for a self-contained
0°–90° example with no external mesh files.

## Live simulator display

**Motion player → Live capture** connects to a protocol-independent state stream,
such as the sibling Behavior Sim runtime at `ws://localhost:8766/state`.
Load [`behavior-sim.urdf`](public/examples/behavior-sim.urdf) to use its two-motor
example. The stream carries named joint positions in radians/meters, simulation
time, session/sequence identifiers, optional base pose and device diagnostics.

Matching joint names map automatically. The panel supports explicit mappings,
connection/stale-state diagnostics, target and measurement inspection, segmented
motion recording, JSON import/export, replay and creation of editable animation
clips. Live mode pauses competing animation/local physics and locks joint editing.
Camera controls remain available. Disconnect keeps the last pose; **Return to
local mode** explicitly unlocks editing. Out-of-limit telemetry is displayed with
a diagnostic instead of silently clamped.

The viewer is observational: it never sends motor commands. Closing it does not
stop the simulator. It records the visualization snapshots it receives, not every
controller cycle. Robot model assets remain loaded through the existing file UI.
See `behavior-sim/spec/common-api.md` for the stream and coordinate conventions.

### Replay an MCAP on a URDF

1. Load the URDF, then drop a local `.mcap` file into the viewer or choose
   **Motion player → Playback → Open recording**. You can also select the URDF and MCAP
   together with **Load Files**.
2. In **Topic data**, select the topics to replay. Standard joint states use
   `name` and `position`. Expand **Field mapping** to edit the topic rules. For custom data, enter paths such as
   `feedback.labels` and `feedback.angles`. Leave the names field empty for
   an indexed array or a scalar. Set the recorded units for each topic.
3. Choose **Map joints**. Matching names are preselected. Assign each remaining
   source to a movable model joint, or leave it on **Ignore**. Use **Unmapped only**
   to review the remaining names. Names belong to their topic, so left and right
   arm topics can each have a `joint1`.
4. Choose **Import recording**, then **Play segment**. **Edit mapping**
   reopens the rules. The browser remembers the last imported rules for the
   model and matching topics. **More actions → Create animation clip** makes the motion editable.

The importer reads JSON, ROS 1 and ROS 2 `sensor_msgs/JointState`, and custom
ROS 2 CDR messages with an embedded `ros2msg` definition. It accepts unchunked,
uncompressed, Zstandard and LZ4 recordings. Unsupported topics are identified in
the dialog. Replay uses MCAP log timestamps, combines simultaneous updates,
and holds each joint's last recorded position between updates. Each import
supports up to 100,000 selected messages containing joint positions. Playback
runs locally, including in the standalone offline HTML.

### Edit and combine MCAP recordings

Open **Motion player → Playback → Open MCAP timeline**. If you already imported
an MCAP for replay, its mapped topics appear as clips. You can also start with
**Add files…** to browse individual topics. Dropping several MCAPs onto the
viewer adds one clip per populated topic from every recording in a single undo step.
Editing works before loading a robot.

1. Select a recording and a topic in **Sources**, then choose **Add clip**. Repeat
   for each topic you want in the output. Each file starts at timeline zero,
   preserving the original delay between its topics. Drag a clip or set **Start**
   in seconds to synchronize recordings from different runs. With **Snap** enabled,
   a dragged clip or trim handle aligns to timeline zero, the playhead, or an edge
   on another clip. A dashed guide marks the alignment. Hold **Shift** to drag
   freely, or uncheck **Snap**.
   For a precise edit, click the ruler near the action and press **Zoom +**.
   Ctrl/⌘ + mouse wheel zooms around the pointer. Use **Pan** or Shift + wheel
   to move the visible time range, and **Fit** to see the whole recording.
   The small marks on the ruler show messages from the selected clip. Click
   near a mark with **Snap** enabled, or use the **Sample ‹ / ›** buttons to
   seek to the previous or next distinct recorded timestamp. Clip moves and
   trims use the visible scale.
2. Drag either clip edge to trim it, or set **In** and **Out** in source-file seconds. To cut out a
   middle section, scrub or enter a time in **Playhead**, split at both ends,
   select the middle clip and choose **Remove**. Move the following clip to the
   cut position to close the gap. **Undo** and **Redo** apply to clip edits.
3. Set **Speed** to `2` for double speed or `0.5` for half speed. **Play** or
   scrub to preview the composition on the loaded URDF. **Map joints…** opens
   the topic field, units, and joint-name rules for the selected source topic.
   Between messages, each joint holds its last value. If clips drive the same
   joint, the latest retained message wins. At equal times, the later clip in
   the composition takes precedence.
4. Choose **Export MCAP** to download `timeline.mcap`. The export contains the
   selected messages, original topics, channel metadata, schemas and payloads.
   MCAP log and publish times follow the edit. Timestamps inside message
   payloads keep their recorded values. Sensor topics with unsupported preview
   encodings can still be cut and exported.

The timeline stays available when you choose **Done** and reopen it during the
same page session. Export before refreshing or leaving the page. Edits run in
browser memory. File-level attachments and metadata records are outside the
topic export.

### Create an animation clip from recorded motion

1. Load the matching robot model, open **Motion player → Live capture**, and click **Connect**.
2. Click **Record motion**, let the simulator run for a few seconds, then click
   **Stop recording**. The panel opens the captured motion in **Playback**.
3. If the recording contains multiple segments, select one. Alternatively, open a previously exported
   `.robotlive.json` file and select a segment from it.
4. Open **More actions → Create animation clip**. This creates an editable copy named
   **Recorded simulation**, selects it, opens the **Animation Editor**, and moves
   its playhead to the beginning. The live viewer connection is disconnected.
5. Press **▶ Play** in the Animation Editor or edit the timeline keyframes.

This operation creates a clip from an existing recording; it does not start
recording or download a file. Use **More actions → Export recording** to save the original
capture, or the Animation Editor's project export to save editable clips. The
original capture is retained in memory. Empty, zero-duration or unmapped captures
produce an actionable message instead of an empty clip.

## Contributing

We welcome contributions from the community! Whether you're fixing bugs, adding features, or improving documentation, your help is appreciated.

- **Bug Reports**: Open an [issue](https://github.com/fan-ziqi/robot_viewer/issues) with details
- **Feature Requests**: Discuss ideas in [Discussions](https://github.com/fan-ziqi/robot_viewer/discussions)
- **Pull Requests**: Submit PRs with clear descriptions and tests

## License

This project is licensed under the [Apache License 2.0](LICENSE).

## Acknowledgements

Robot Viewer builds upon the excellent work of the open-source robotics community. This project integrates several powerful open-source projects:

- **[urdf-loader](https://github.com/gkjohnson/urdf-loaders)** - Robust URDF loading for Three.js
- **[xacro-parser](https://github.com/gkjohnson/xacro-parser)** - ROS Xacro file format parser for Javascript
- **[mujoco_wasm](https://github.com/zalo/mujoco_wasm)** - MuJoCo physics engine compiled to WebAssembly
- **[usd-viewer](https://github.com/needle-tools/usd-viewer)** - OpenUSD viewer with rich USDStage support
- **[mechaverse](https://github.com/jurmy24/mechaverse)** - Universal 3D viewer for robot models, providing valuable design inspiration

Special thanks to all the maintainers and contributors of these projects for their foundational work.

Parts of this project were developed with the assistance of [Cursor](https://cursor.sh).
