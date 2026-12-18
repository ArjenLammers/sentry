# Mendix implementation of [Sentry](https://sentry.io) (version 3.0.1)

## Implemented parts of the platform
 - Mendix Native client and Web/Desktop (using @sentry/browser 10.78.0 and @sentry/react-native 8.39.0, which share @sentry/core 10.78.0)
     - Redirection of client logs (see the note on the React client below)
     - Capture message (JavaScript action `CaptureMessage`)
     - Uncaught errors
     - Breadcrumbs (JavaScript action)
     - User correlation (JavaScript action)
     - Tags (JavaScript action)
     - User specific configuration
     - Performance monitoring: transactions and children (JavaScript actions, back in 3.0.1)
 - Mendix Runtime (using the Sentry Java SDK 8.69.0)
     - Redirection of Mendix logging to Sentry (including Mendix runtime version, model revision, hostname and lognode)
     - Performance monitoring: transactions and children (Java actions, back in 3.0.1)

### Performance monitoring
Removed in 2.0.0 and back in 3.0.1 (and 2.0.2), with the same actions as in 1.4, so models that still call them work again unchanged.
- **Runtime** (toolbox *Sentry (Runtime)*, microflows): *Performance - Start Transaction* (`name`, `op`), *Start Child* (`op`, `description`), *Finish Child* (`didError`), *Finish Transaction* (`didError`). Open transactions and children are kept per request, like a stack: *Start Child* belongs to the transaction started last, *Finish* closes the one started last. `didError = true` gives status `internal_error`, otherwise `ok`. The transaction gets tag `username`.
- **Client** (toolbox *Sentry (Web/Desktop/Native)*, nanoflows, web and native): *Performance - Start transaction* (`name`, `op`) returns an id, *Start child* (`transactionId`, `op`, `description`) returns an id, *Finish child* (`childId`), *Finish transaction* (`transactionId`). With SDK 10 these are spans: the transaction is a root span (shown in Sentry's trace view), a child's `description` is its span name. Client transactions get no status (shown as `unknown`), as in 1.4. Example: nanoflow `Sentry.Synchronization` (folder *Example*).
- **Transactions are only sent with a traces sample rate:** runtime: *Traces sample rate* in the Administration snippet (tab Runtime, restart needed); web and native: `"tracesSampleRate": 1.0` in the configuration JSON. Without it the actions do nothing, at no cost.
- A *Finish* or *Start Child* without a matching start logs a warning on log node `Sentry` (runtime) or the console (client) instead of failing the microflow (1.4 threw an exception on the runtime).
- Self-hosted Sentry must store transactions: the `errors-only` profile doesn't. Verified with Sentry 26.11 and 23.5.2 (feature-complete).

### Sentry server
Version 3.0 supports **Sentry 25.11.1 or newer** for self-hosted (sentry.io is always current). It was tested against self-hosted 26.11.0 (performance monitoring: with the `feature-complete` profile). In a test against self-hosted 23.5.2 all events also arrived, but older servers are not supported by the SDKs (for example the source map upload of React Native SDK 8); use version 2.0 there.

### Client logs and the React client
With the React client (Mendix 10+), the module can't redirect the messages of nanoflow **Log message** activities in the browser: they don't pass through `mx.logger`, and they only reach the runtime log in developer mode. The module still reports failed client actions and messages logged through `mx.logger` (JavaScript actions, widgets). For messages that must reach Sentry from the browser, use the JavaScript action **Capture Message** (`Sentry.CaptureMessage`), which sends regardless of the configured log level.

### Log levels
Each configuration (Runtime, Web, Native) has a **Log level**: the minimum level of log messages sent to Sentry (default WARNING). Mendix levels map to Sentry levels as trace → debug, debug → debug, info → info, warning → warning, error → error, critical → fatal.
- **Runtime:** the level applies to *every* runtime log node, including the runtime's own (SQL, requests, ...). Don't set it to TRACE or DEBUG. Keep it at INFO or higher, and raise only the log nodes you need for the subscriber `Sentry` (Mendix Cloud log levels or the M2EE admin API, e.g. `set_log_level` for node `MyModule` to TRACE).
- **Web (React client):** redirects messages logged through `mx.logger` (JavaScript actions, widgets) at every level. Nanoflow log activities aren't redirected in the browser (see above).
- **Native:** redirects all client log messages, including the client's own synchronization and database logs at DEBUG/TRACE. Use low levels for diagnosis only.

### Tested Sentry servers
| Module | Self-hosted 23.5.2 | Self-hosted 26.11.0 |
|---|---|---|
| 2.0.0 | ✅ | ✅ |
| 2.0.1 (gson CVE fix) | – | ✅ |
| 2.0.2 (performance actions back) | ✅ incl. transactions | ✅ incl. transactions |
| 3.0.0 | ✅ (below the supported minimum 25.11.1) | ✅ |
| 3.0.1 (performance actions back) | ✅ incl. transactions (below the supported minimum 25.11.1) | ✅ incl. transactions |

Details, test runs and evidence: [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## Mendix Native

The implementation on the Mendix Native domain consists of the following component:
 - The Mendix Module (Sentry) containing a widget and Javascript actions
 - The Sentry library included in the Mendix Native Template

The implementation of Sentry is implemented quite early as a static initialization inside the widget source.

### Installation instructions

#### Preparations

Collect the following values from the Sentry UI:

 - **DSN**: Settings > sentry > project > Client Keys (DSN) (e.g. http://XXXXXXXXXXXXX@sentryhost.westeurope.cloudapp.azure.com:9000/3)

 - **Environment** to target (e.g. dev/test/prod/...)\

#### Mendix Native Template
Use Native Template 14.x for Mendix 10.24 (React Native 0.77). Assuming you already have your Mendix Native project locally, execute the following commands with the command line in the project's directory.

If an older version is installed
```
npm uninstall @sentry/react-native
```

```
npm install --save-exact --legacy-peer-deps @sentry/react-native@8.39.0
```

The version must be exactly the one the module's widget uses. `--legacy-peer-deps` skips the SDK's optional Expo peers, whose version ranges conflict with React Native 0.77. Autolinking adds the native SDK; the module was tested this way.

Optional: to upload source maps and debug files, also run `npx @sentry/wizard@latest -i reactNative` (it adds the Sentry Gradle/Xcode build steps). Tracing is configured by the module (`tracesSampleRate` in the configuration JSON), not by the wizard.

#### Mendix Model
Perform the following steps:
- Import the module into the project (e.g. from the App Store)
- Implement the `Sentry.Administration` snippet into your project.
- Attach `Sentry.AfterStartup` to your after startup flow.
- Mendix Native
	- Include the Sentry widget on your homepages (e.g. for both the Anonymous and User homepage)
	- Configure the Native Sentry settings.
	- Add the `Sentry.NativeConfiguration` to your Offline Synchronization profile.
- Desktop/Web
	- Connect the InitWebSentry nanoflow to a nanoflow which starts early in your app.
	- Configure the Native Sentry settings.
- Apply the Sentry actions within your model where they suit the best.
- Apply the Sentry configuration at the Native and Runtime Configuration in the `Administration`


### Debugging

If everything is configured correct, all will magically work and messages will arrive on your Sentry host. If this is not the case, take the following steps:
- Set the `debug` attribute in the JSON object of the `NativeDefaultConfig` and the `Configuration` in  *Native Configuration* to true.
- Attach your device to a development environment.
- Inspect the log messages with e.g. Logcat of Android Studio.


### Development
#### Dependency management
Seen all components (native template, widget and Javascript actions) need to be aware of the Sentry API, they require the Node modules in all parts. It is recommended to pin the version and upgrade all components at the same time. My preferred order is:
- Upgrade the Native Template
- Upgrade the widget (in `widgets.src/js`; needs Node 22 for `@mendix/pluggable-widgets-tools` 10.24, build with `npm run release`)
- Copy the overlapping modules of `javascriptsource/sentry/actions/node_modules` and `widgets.src/js/node_modules` from the `widgets.src` to the `javascriptactions`

#### Manual patch of @sentry/react-native to resolve promise library
Not needed since 2.0.0: the widget lists `promise` as its own dependency, and it built and ran with Native Template 14 without the patch.
It solved the issue described at https://github.com/getsentry/sentry-react-native/issues/2147 (older setup: add `"promise": "^8.3.0"` to the `dependencies` of `widgets.src\js\node_modules\@sentry\react-native\package.json`).

## Mendix Runtime

### Installation instructions

- Model
  - Attach the AfterStartup microflow to the after startup sequence.
  - Make the snippet `Sentry.Administration` available in the application for configuration.
  - Connect the `Administrator` module role to a project role.
- Configure the environments through the added snippet.
- Restart the application if configuration is completed.



# Upgrade instructions

## From 3.0.0 to 3.0.1
Performance monitoring is back (see *Performance monitoring* above): apps that still call the 1.x performance actions compile again without changes.
- Restored with the 1.4 names and parameters: JavaScript actions `StartTransaction`, `StartChild`, `FinishChild`, `FinishTransaction`; Java actions `Runtime_StartTransaction`, `Runtime_StartChild`, `Runtime_FinishChild`, `Runtime_FinishTransaction`; nanoflow `Sentry.Synchronization` (now executable by the module roles `User` and `Administrator`); attribute `RuntimeConfiguration.TracesSampleRate`.
- `"tracesSampleRate"` in the Web/Native configuration JSON is used again (3.0.0 ignored it with a warning). `tracesSampler`, `enableTracing`, `profilesSampleRate` and `integrations` are still ignored.
- **Native: update the widget** (`mendix.Sentry.mpk` 3.0.1, part of the module package) and rebuild/redeploy the native app bundle. The Native Template needs no change (`@sentry/react-native` 8.39.0).
- **Enter the traces sample rate again**: the upgrade to 2.0.0 dropped the column with the 1.x value. Runtime: Administration snippet, then restart. Web/native: add `"tracesSampleRate"` to the configuration JSON.

## From 2.0.0 to 3.0.0
- New SDKs: `@sentry/browser` 10.78.0, `@sentry/react-native` 8.39.0, Sentry Java 8.69.0. Self-hosted Sentry must be **25.11.1 or newer**.
- **Java dependencies are managed by Mendix**: the module declares `io.sentry:sentry:8.69.0` in its module settings (*Java Dependencies*) instead of shipping jars in `userlib`. Studio Pro resolves it into `vendorlib/`, which you commit like the rest of the app. Resolving needs access to Maven Central or to the Maven repository configured in Studio Pro's preferences; the module package also contains the resolved jar.
- **After importing, delete the old jars from `userlib`**: `sentry-4.3.0.jar` and `gson-2.8.5.jar` (from 1.x/2.0.0) and their `.RequiredLib.Sentry` files. Importing the module doesn't remove them and the build doesn't complain. The runtime evicts the older Sentry jar itself, but `gson-2.8.5.jar` (CVE-2022-25647) stays loaded and in your deployment package.
- Native: install `@sentry/react-native@8.39.0` in the Native Template and rebuild your app (see above).
- The `Configuration` JSON can no longer contain `integrations` or tracing options (`tracesSampleRate`, ...): they're ignored with a warning in the log. (3.0.1: `tracesSampleRate` is supported again.)
- The SDKs no longer derive the user's IP address unless you pass `"sendDefaultPii": true` in the `Configuration` JSON, or set it with **Set User**.
- The Mendix severity `critical` is still accepted and sent as `fatal`, as before.

## From 1.x to 2.0.0
- Requires Mendix 10.24 or newer, **Atlas Core** (Atlas 3) and **Data Widgets** (the Administration snippet uses Combo box and Data grid 2). Works with the React client.
- After importing, run **Update all widgets** (App > Update all widgets) if Studio Pro reports CE0463 for the Combo boxes or the Data grid: the module was built against Data Widgets 3.11.11. Verified with the Data Widgets 2.31.0 of a new 10.24.1 app.
- Native: Native Template 14.x (React Native 0.77), with `@sentry/react-native` installed (version 2.0.0: 5.5.0; version 3.0.0: 8.39.0, see the installation instructions). The Native Template must also contain the native dependencies of your other widgets.
- Performance monitoring is removed in 2.0.0, 2.0.1 and 3.0.0: the JavaScript actions `StartTransaction`, `FinishTransaction`, `StartChild` and `FinishChild`, the Java actions `Runtime_*`, the attribute `TracesSampleRate` and the example nanoflow `Synchronization`. **Upgrade to 2.0.2 or 3.0.1 instead** to keep them (see above).
- React client: replace nanoflow **Log message** activities that should reach Sentry with **Capture Message** (see above).

## From any to 1.1.0
The Native_X Javascript actions are now suitable for Web/Desktop and have been renamed to generic names, e.g. from Native_StartTransaction to StartTransaction.
You might have to reselect the actions in your model.

## From 0.5 to 0.6

The constant `Sentry.NativeConfig` has been renamed to `Sentry.NativeDefaultConfig`. This configuration will only be used if no `Sentry.NativeConfigruation` has been configured.

## From 0.4 to 0.5

Make sure that sentry-4.3.0.jar is the only sentry-X.jar in the userlib folder of your Mendix project.

## From 0.3 to 0.4

None.

## From 0.2 to 0.3

- Re-read the installation instructions. The majority of instructions are new.

## From 0.1 to 0.2

- The constant `Sentry.SentryConfig` has been renamed to `Sentry.NativeConfig`
- The actions for Mendix Native have been prefixed with `Native_` (e.g. from `AddTag` to `Native_AddTag`)



