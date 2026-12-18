package sentry.impl;

public class SentryConstants {
	public static final String LOGNODE = "Sentry";
	// IContext.getData() keys of the transaction and child stacks of the Runtime_* performance actions
	public static final String TRANSACTION_KEY = "sentry.transactions";
	public static final String CHILD_KEY = "sentry.children";
}
