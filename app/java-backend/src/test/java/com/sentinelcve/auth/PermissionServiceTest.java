package com.sentinelcve.auth;

import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class PermissionServiceTest {

    private static AppUser user(String role) {
        return new AppUser("u1", "Tester", "tester", null, null, role, true, null, 0, 0, null, null, null);
    }

    @Test
    void allowsHonoursLevels() {
        assertFalse(Permissions.allows(Permissions.NONE, false));
        assertTrue(Permissions.allows(Permissions.VIEW, false));
        assertFalse(Permissions.allows(Permissions.VIEW, true));
        assertTrue(Permissions.allows(Permissions.MANAGE, true));
    }

    @Test
    void superAdminHasEverything() {
        PermissionService svc = new PermissionService(mock(RoleRepository.class));
        assertTrue(svc.can(user(AppUser.SUPERADMIN), "db-config", true));
        assertTrue(svc.can(user(AppUser.SUPERADMIN), "roles", true));
    }

    @Test
    void customRoleOnlyGetsWhatWasGranted_andAdminOnlyIsIgnored() {
        RoleRepository repo = mock(RoleRepository.class);
        when(repo.find("ops")).thenReturn(Optional.of(new RoleRepository.Role("ops", "Ops", "",
            Map.of("schedule", "view", "nvd-api", "manage", "org-directory", "manage", "roles", "manage"))));
        PermissionService svc = new PermissionService(repo);
        AppUser u = user("ops");

        assertTrue(svc.can(u, "schedule", false));
        assertFalse(svc.can(u, "schedule", true));
        assertTrue(svc.can(u, "nvd-api", true));
        assertFalse(svc.can(u, "db-config", false));
        assertFalse(svc.can(u, "org-directory", false));
        assertFalse(svc.can(u, "roles", false));
        assertTrue(svc.canAccessSystem(u));
    }

    @Test
    void unknownRoleHasNoSystemAccess() {
        RoleRepository repo = mock(RoleRepository.class);
        when(repo.find("ghost")).thenReturn(Optional.empty());
        assertFalse(new PermissionService(repo).canAccessSystem(user("ghost")));
    }

    @Test
    void sanitizeDropsUnknownKeysInvalidLevelsAndAdminOnlyGrants() {
        Map<String, String> out = RoleController.sanitize(Map.of(
            "schedule", "manage", "logs", "bogus", "nope", "manage", "org-directory", "manage"));
        assertEquals(Permissions.FEATURES.size(), out.size());
        assertEquals("manage", out.get("schedule"));
        assertEquals("none", out.get("logs"));
        assertEquals("none", out.get("org-directory"));
        assertFalse(out.containsKey("nope"));
    }
}
