import { Component, createElement } from "react";
import * as SentryAPI from "@sentry/react-native";
import { addLogListener } from "mendix/logging";

if (mx.data) {
    console.info("[Sentry] Init..");
    mx.data.getOffline('Sentry.NativeConfiguration', [], {}, 
    function(objs) { 
        let genericConfig = null;
        for(let i = 0; i < objs.length; i++) {
            let config = objs[i];
            if (config.get("Scope") == 'USER') {
                console.info("[Sentry] Initializing using personalized configuration " + config.getGuid());
                initializeSentry(config);
                return;
            } else if (config.get("Scope") == 'GENERIC') {
                genericConfig = config;
            }
        }
        if (genericConfig == null) {
            console.error("[Sentry] No configuration found!");
        } else {
            console.info("[Sentry] Initializing using generic configuration " + genericConfig.getGuid());
            initializeSentry(genericConfig);
        }
    }, 
    function(e) { 
        console.error(e); 
    });
}

function logListener(level, logNode, ...args) {
    const message = args.map(arg => arg instanceof Error ? arg.message : String(arg)).join(", ");

    let severity = null;
    switch(level) {
        case "critical":
            severity = 'fatal';
            break;
        case "error":
            switch (String(window.MENDIXLOGLEVEL)) {
                case "CRITICAL": return;
            }
            severity = 'error';
            break;
        case "warning":
            switch (String(window.MENDIXLOGLEVEL)) {
                case "CRITICAL": return;
                case "ERROR": return;
            }
            severity = 'warning';
            break;
        case "info":
            switch (String(window.MENDIXLOGLEVEL)) {
                case "CRITICAL": return;
                case "ERROR": return;
                case "WARNING": {
                    return;
                }
            }
            severity = 'info';
            break;
        case "debug":
            switch (String(window.MENDIXLOGLEVEL)) {
                case "CRITICAL": return;
                case "ERROR": return;
                case "WARNING": return;
                case "INFO": return;
            }

            severity = 'debug';
            break;
        case "trace":
            switch (String(window.MENDIXLOGLEVEL)) {
                case "CRITICAL": return;
                case "ERROR": return;
                case "WARNING": return;
                case "INFO": return;
                case "DEBUG": return;
            }
            severity = 'debug';
            break;
        default:
            return;
    }

    SentryAPI.captureMessage(message, severity);
}

function initializeSentry(nativeConfiguration) {
    if (!nativeConfiguration.get('Enabled')) {
        console.info("[Sentry] Sentry is disabled.");
        return;
    }

    let sentryConfig = {
        dsn: nativeConfiguration.get("DSN"),
        defaultIntegrations: false,
        // The React Native SDK attaches a (synthetic) stack trace to messages by default; Sentry then titles and
        // groups log messages by the minified top frame instead of the message. Can be enabled in Configuration.
        attachStacktrace: false
    };

    window.MENDIXLOGLEVEL = nativeConfiguration.get("LogLevel");
    console.info("LOGLEVEL: " + window.MENDIXLOGLEVEL);
	if (!window.MENDIXLOGLEVEL) {
        window.MENDIXLOGLEVEL = "WARNING";
    }
    
    let additionalConfig = nativeConfiguration.get("Configuration");
    if (additionalConfig && additionalConfig.startsWith('{')) {
        sentryConfig = {
            ...sentryConfig,
            ...JSON.parse(additionalConfig)
        };
    }
    // "tracesSampleRate" is supported again (3.0.1, performance actions). Options JSON can't express (functions:
    // tracesSampler, integrations), removed from the SDK (enableTracing, SDK 9) or needing an integration the module
    // doesn't add (profilesSampleRate) are dropped from older configurations.
    ["tracesSampler", "enableTracing", "profilesSampleRate", "integrations"].forEach(key => {
        if (key in sentryConfig) {
            console.warn("[Sentry] Ignoring unsupported configuration option: " + key);
            delete sentryConfig[key];
        }
    });

    console.info("[Sentry] Initializing using configuration: ", sentryConfig);
   
    SentryAPI.init(sentryConfig);
    // replay breadcrumbs added before init (see the AddBreadcrumb action)
    (globalThis.__mxSentryPendingBreadcrumbs || []).splice(0).forEach(b => SentryAPI.addBreadcrumb(b));

    /*
    if (typeof mx.logger.addHandler !== "undefined") {
        mx.logger.addHandler((level, message) => {
            logListener(level, message);
        });
    } else {
        // 9.13-9.15 don't have mx.logger.addHandler anymore, overriding standard log
        if (mx.logger.hasOwnProperty("_log")) {
            return;
        }
        mx.logger._log = mx.logger.log;
        mx.logger.log = function(level, ...messages) {
            try {
                const message = messages.map(m => m instanceof Error ? m.message + m.stack : String(m)).join(" ");
                logListener(level, message);
            } catch(e) {
            }
            let result = mx.logger._log.apply(this, arguments);
            return result;
        };
    } */

    addLogListener(logListener);
    
    if (typeof mx.onError === "function" && !mx.onError.sentryWrapped) {
        const originalOnError = mx.onError;
        mx.onError = function(e) {
            SentryAPI.captureException(e);
            console.info("[Sentry] Exception catched!");
            return originalOnError.apply(this, arguments);
        };
        mx.onError.sentryWrapped = true;
    }
    console.info("[Sentry] Initialized..");
    
}

export class Sentry extends Component {

    constructor(props) {
        super(props);

    }

    render() {
        return (
            null
        );
    }
}
