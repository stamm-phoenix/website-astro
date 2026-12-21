<script lang="ts">
  // Port of pages/leitendenbereich/index.astro of website-astro
  import StaffOverviewLinks from '../../../../web/src/components/StaffOverviewLinks.svelte';
  import StaffDashboard from '../../../../web/src/components/StaffDashboard.svelte';
  import StaffGreeting from '../../../../web/src/components/StaffGreeting.svelte';
  import StaffModuleSearch from '../../../../web/src/components/StaffModuleSearch.svelte';
  import NikolausStaffNotice from '../../../../web/src/components/nikolaus/NikolausStaffNotice.svelte';
  import StaffModuleSection from '../../../../web/src/components/StaffModuleSection.svelte';
  import NikolausStaffSection from '../../../../web/src/components/nikolaus/NikolausStaffSection.svelte';
  import {
    NIKOLAUS_CONTROL_MODULE,
    NIKOLAUS_MODULES,
  } from '../../../../web/src/lib/staffModulesNikolaus';
  import { STAFF_MODULE_SECTIONS } from '../../../../web/src/lib/staffSections';
  import ClientOnly from '#lib/components/ClientOnly.svelte';

  const sections = STAFF_MODULE_SECTIONS.filter((section) => section.modules.length > 0);
  const searchGroups = [
    ...sections,
    { id: 'nikolaus', title: 'Nikolausdienst', modules: [NIKOLAUS_CONTROL_MODULE] },
  ];
</script>

<section class="space-y-3" aria-label="Begrüßung und Suche">
  <StaffGreeting />
  <!-- On wide screens the sidebar has the search -->
  <div class="max-w-xl xl:hidden">
    <StaffModuleSearch groups={searchGroups} nikolausModules={NIKOLAUS_MODULES} variant="start" />
  </div>
  <StaffOverviewLinks />
</section>

<ClientOnly>
  <div class="mt-4"><NikolausStaffNotice /></div>
</ClientOnly>

<StaffDashboard />

<section aria-labelledby="all-areas-heading" class="mt-8">
  <h2 id="all-areas-heading" tabindex="-1" class="font-serif text-lg font-semibold text-brand-900">
    Alle Bereiche
  </h2>
  {#each sections as section (section.id)}
    <StaffModuleSection title={section.title} modules={section.modules} />
  {/each}
  <ClientOnly><NikolausStaffSection /></ClientOnly>
</section>
