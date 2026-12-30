import { useAtomValue } from "@effect/atom-react";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import type { ComponentProps } from "react";

import { providersByEnvironmentIgnoringCheckedAtAtom } from "../../../state/server";
import {
  AcpRegistryAgentIcon,
  officialAcpRegistryIconUrlForAgentId,
} from "../../settings/AcpRegistryIcon";
import { isWorkstreamsProvider } from "./workstream.logic";

type Props = ComponentProps<typeof AcpRegistryAgentIcon> & { readonly name: string };

const DROID_ICON = officialAcpRegistryIconUrlForAgentId("factory-droid");

/** T3 gives a local command no icon. Its callers pass the provider's name but not which it is. */
function LocalAgentIcon({ name, ...props }: Props) {
  const isDroid = useAtomValue(providersByEnvironmentIgnoringCheckedAtAtom, (environments) =>
    [...environments.values()]
      .flat()
      .some(
        (provider) =>
          resolveProviderInstanceDisplayName(provider) === name && isWorkstreamsProvider(provider),
      ),
  );
  return <AcpRegistryAgentIcon {...props} icon={isDroid ? DROID_ICON : null} />;
}

export function DroidAgentIcon({ name, ...props }: Props) {
  return props.icon === null ? (
    <LocalAgentIcon name={name} {...props} />
  ) : (
    <AcpRegistryAgentIcon {...props} />
  );
}
