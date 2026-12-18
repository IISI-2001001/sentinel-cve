package com.sentinelcve.auth;

import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Resolves a user's effective per-feature permission level from their role. */
@Service
public class PermissionService {

    private final RoleRepository roles;
    private final Map<String, Map<String, String>> cache = new ConcurrentHashMap<>();

    public PermissionService(RoleRepository roles) {
        this.roles = roles;
    }

    public Map<String, String> permissionsOf(AppUser user) {
        if (user == null) return none();
        if (user.isSuperAdmin()) return all(Permissions.MANAGE);
        return cache.computeIfAbsent(String.valueOf(user.role()), this::loadRole);
    }

    public boolean can(AppUser user, String feature, boolean write) {
        return Permissions.allows(permissionsOf(user).getOrDefault(feature, Permissions.NONE), write);
    }

    public boolean canManage(String feature) {
        return can(AuthController.current(), feature, true);
    }

    /** Whether the user can see at least one system-management feature. */
    public boolean canAccessSystem(AppUser user) {
        return permissionsOf(user).values().stream().anyMatch(l -> !Permissions.NONE.equals(l));
    }

    public void invalidate() {
        cache.clear();
    }

    private Map<String, String> loadRole(String roleId) {
        Map<String, String> out = none();
        roles.find(roleId).ifPresent(role -> {
            for (Permissions.Feature f : Permissions.FEATURES) {
                String level = role.permissions().get(f.id());
                if (!f.adminOnly() && level != null && Permissions.LEVELS.contains(level)) out.put(f.id(), level);
            }
        });
        return out;
    }

    private static Map<String, String> none() {
        return all(Permissions.NONE);
    }

    private static Map<String, String> all(String level) {
        Map<String, String> m = new LinkedHashMap<>();
        for (Permissions.Feature f : Permissions.FEATURES) m.put(f.id(), level);
        return m;
    }
}
