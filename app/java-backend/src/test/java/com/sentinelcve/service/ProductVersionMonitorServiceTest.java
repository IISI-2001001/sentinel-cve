package com.sentinelcve.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sentinelcve.db.PersistenceRepository;
import com.sentinelcve.model.MonitoredProduct;
import com.sentinelcve.model.ProductVersionEvent;
import com.sentinelcve.model.Project;
import com.sentinelcve.model.ProjectProductBinding;
import com.sentinelcve.model.VersionSourceConfig;
import com.sentinelcve.provider.ProductProviderService.VersionEntry;
import com.sentinelcve.state.AppState;
import com.sentinelcve.versionsource.VersionSourceRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ProductVersionMonitorServiceTest {

    private AppState state;
    private PersistenceRepository repository;
    private VersionSourceRegistry sources;
    private ProductVersionMonitorService service;

    @BeforeEach
    void setUp() {
        state = new AppState();
        repository = mock(PersistenceRepository.class);
        sources = mock(VersionSourceRegistry.class);
        when(sources.defaultConfigFor(any())).thenReturn(VersionSourceConfig.of("endoflife", "slug", "kong"));
        service = new ProductVersionMonitorService(state, repository, sources, mock(MailService.class),
            mock(LogService.class), mock(StateService.class), new ObjectMapper());
    }

    private static MonitoredProduct product() {
        MonitoredProduct p = new MonitoredProduct();
        p.setId("kong_gateway");
        p.setName("Kong Gateway");
        return p;
    }

    private static ProductVersionEvent event(String version, String line) {
        ProductVersionEvent e = new ProductVersionEvent();
        e.setProductId("kong_gateway");
        e.setProductName("Kong Gateway");
        e.setVersion(version);
        e.setVersionLine(line);
        e.setChannel("LTS");
        e.setReleaseDate("2026-12-16T00:00:00Z");
        e.setSourceUrl("https://example.com/" + version);
        return e;
    }

    private void bindProject(String name, String env, String target) {
        ProjectProductBinding b = new ProjectProductBinding();
        b.setProductId("kong_gateway");
        b.setEnvironment(env);
        b.setTargetVersion(target);
        Project p = new Project();
        p.setId("prj-" + name);
        p.setName(name);
        p.setProductBindings(List.of(b));
        state.projects.add(p);
    }

    @Test
    void failedDeliveryIsQueuedAndRetriedUntilDelivered() {
        state.versionMonitorConfig.setTeamsEnabled(true);
        state.versionMonitorConfig.setTeamsWebhookUrl("http://127.0.0.1:1/unreachable");
        ProductVersionEvent e = event("3.10.0.6", "3.10");
        e.setId("evt-1");
        e.setDetectedAt(Instant.now().toString());

        int[] sent = service.notifyEvents(List.of(e), Instant.now());

        assertEquals(0, sent[1]);
        assertEquals(List.of("evt-1"), state.versionMonitorConfig.getPendingNotifyEventIds());
        verify(repository, never()).markVersionEventsNotified(any());

        when(repository.listVersionEventsByIds(List.of("evt-1"))).thenReturn(List.of(e));
        assertEquals(1, service.loadPending().size());

        e.setNotifiedAt(Instant.now().toString());
        assertTrue(service.loadPending().isEmpty());
        assertTrue(state.versionMonitorConfig.getPendingNotifyEventIds().isEmpty());
    }

    @Test
    void noConfiguredChannelDoesNotQueueRetry() {
        ProductVersionEvent e = event("3.10.0.6", "3.10");
        e.setId("evt-2");

        service.notifyEvents(List.of(e), Instant.now());

        assertTrue(state.versionMonitorConfig.getPendingNotifyEventIds().isEmpty());
    }

    @Test
    void firstCheckOnlyWritesBaselineAndReturnsNoNotifiableEvents() throws Exception {
        when(sources.fetch(any())).thenReturn(List.of(new VersionEntry("3.10.0.5", "3.10", "LTS", null, "u")));
        when(repository.countVersionEventsForProduct("kong_gateway")).thenReturn(0);
        when(repository.insertVersionEventIfAbsent(any())).thenReturn(true);

        List<ProductVersionEvent> created = service.checkProduct(product(), Instant.now());

        assertTrue(created.isEmpty());
        verify(repository).insertVersionEventIfAbsent(argThat(ProductVersionEvent::isBaseline));
    }

    @Test
    void laterCheckReturnsOnlyVersionsNotSeenBefore() throws Exception {
        when(sources.fetch(any())).thenReturn(List.of(
            new VersionEntry("3.10.0.5", "3.10", "LTS", null, "u"),
            new VersionEntry("3.4.3.12", "3.4", "LTS", null, "u")));
        when(repository.countVersionEventsForProduct("kong_gateway")).thenReturn(2);
        when(repository.insertVersionEventIfAbsent(any())).thenAnswer(inv ->
            "3.10.0.5".equals(((ProductVersionEvent) inv.getArgument(0)).getVersion()));

        List<ProductVersionEvent> created = service.checkProduct(product(), Instant.now());

        assertEquals(1, created.size());
        assertEquals("3.10.0.5", created.get(0).getVersion());
        assertFalse(created.get(0).isBaseline());
    }

    @Test
    void unconfiguredProductIsRejectedWithoutFetching() throws Exception {
        when(sources.defaultConfigFor(any())).thenReturn(null);

        assertThrows(IllegalArgumentException.class, () -> service.checkProduct(product(), Instant.now()));
        verify(sources, never()).fetch(any());
    }

    @Test
    void tooManyNewVersionsAbortsTheRoundWithoutWriting() throws Exception {
        List<VersionEntry> many = new ArrayList<>();
        for (int i = 0; i < 25; i++) many.add(new VersionEntry("3.10.0." + i, "3.10", "LTS", null, "u"));
        when(sources.fetch(any())).thenReturn(many);
        when(repository.countVersionEventsForProduct("kong_gateway")).thenReturn(3);

        assertThrows(IllegalStateException.class, () -> service.checkProduct(product(), Instant.now()));
        verify(repository, never()).insertVersionEventIfAbsent(any());
    }

    @Test
    void majorVersionRegressionAbortsTheRound() throws Exception {
        when(sources.fetch(any())).thenReturn(List.of(new VersionEntry("2.8.1", "2.8", "Stable", null, "u")));
        when(repository.countVersionEventsForProduct("kong_gateway")).thenReturn(1);
        when(repository.listVersionsForProduct("kong_gateway")).thenReturn(java.util.Set.of("3.10.0.2"));

        assertThrows(IllegalStateException.class, () -> service.checkProduct(product(), Instant.now()));
        verify(repository, never()).insertVersionEventIfAbsent(any());
    }

    @Test
    void changedSourceRebaselinesWithoutNotifying() throws Exception {
        service.setSource("kong_gateway", VersionSourceConfig.of("github", "repository", "a/b"));
        when(sources.fetch(any())).thenReturn(List.of(new VersionEntry("3.10.0.5", "3.10", "LTS", null, "u")));
        when(repository.countVersionEventsForProduct("kong_gateway")).thenReturn(4);
        when(repository.insertVersionEventIfAbsent(any())).thenReturn(true);

        assertTrue(service.checkProduct(product(), Instant.now()).isEmpty());
        verify(repository).insertVersionEventIfAbsent(argThat(ProductVersionEvent::isBaseline));
        assertTrue(state.versionMonitorConfig.getProductRebaseline().isEmpty());
    }

    @Test
    void affectedProjectsAreOnlyThoseBehindInTheSameLine() {
        bindProject("A", "PRD", "3.10.0.2");
        bindProject("B", "UAT", "3.10.0.5");
        bindProject("C", "PRD", "3.14.0.18");

        List<Map<String, String>> affected = service.affectedProjects(event("3.10.0.5", "3.10"));

        assertEquals(1, affected.size());
        assertEquals("A", affected.get(0).get("projectName"));
    }

    @Test
    void mailListsEveryNewVersionAndEveryImpactWithoutCap() {
        for (int i = 0; i < 25; i++) bindProject("P" + i, "PRD", "3.10.0.1");
        bindProject("Other", "PRD", "3.4.3.1");
        List<ProductVersionEvent> events = List.of(event("3.10.0.5", "3.10"));

        List<ProductVersionMonitorService.ImpactRow> impacts = service.impactRows(events);
        assertEquals(26, impacts.size());

        Map<String, List<ProductVersionEvent>> byProduct = new LinkedHashMap<>();
        byProduct.put("Kong Gateway", new ArrayList<>(events));
        String text = ProductVersionMonitorService.buildText(byProduct, impacts, Instant.now());
        String html = ProductVersionMonitorService.buildHtml(byProduct, impacts, Instant.now());

        for (int i = 0; i < 25; i++) {
            assertTrue(text.contains("| P" + i + " |"));
            assertTrue(html.contains("<td>P" + i + "</td>"));
        }
        assertTrue(text.contains("3.10 LTS"));
        assertTrue(html.contains("https://example.com/3.10.0.5"));
        assertTrue(ProductVersionMonitorService.buildSubject(byProduct).contains("偵測到 1 個新版本"));
    }
}
