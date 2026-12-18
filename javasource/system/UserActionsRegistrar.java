package system;

import com.mendix.core.actionmanagement.IActionRegistrator;

public class UserActionsRegistrar
{
  public void registerActions(IActionRegistrator registrator)
  {
    registrator.registerUserAction(myfirstmodule.actions.SetRuntimeTag.class);
    registrator.registerUserAction(myfirstmodule.actions.Sleep.class);
    registrator.registerUserAction(myfirstmodule.actions.ThrowRuntimeException.class);
    registrator.registerUserAction(sentry.actions.InitializeSentry.class);
    registrator.registerUserAction(sentry.actions.Runtime_FinishChild.class);
    registrator.registerUserAction(sentry.actions.Runtime_FinishTransaction.class);
    registrator.registerUserAction(sentry.actions.Runtime_StartChild.class);
    registrator.registerUserAction(sentry.actions.Runtime_StartTransaction.class);
    registrator.registerUserAction(system.actions.VerifyPassword.class);
  }
}
