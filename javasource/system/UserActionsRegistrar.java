package system;

import com.mendix.core.actionmanagement.IActionRegistrator;

public class UserActionsRegistrar
{
  public void registerActions(IActionRegistrator registrator)
  {
    registrator.registerUserAction(myfirstmodule.actions.SetRuntimeTag.class);
    registrator.registerUserAction(myfirstmodule.actions.ThrowRuntimeException.class);
    registrator.registerUserAction(sentry.actions.InitializeSentry.class);
    registrator.registerUserAction(system.actions.VerifyPassword.class);
  }
}
