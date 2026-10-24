package yeow;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.logging.Logger;

/**
 * `/yeow` 管理命令的**平台无关实现**（load / install / update / unload / uninstall / reload / profile / track）。
 *
 * <p>平台模块只负责三件事：把 Bukkit 的 `CommandSender` 适配成 {@link Sender}、把命令实例注册进
 * 命令表、提供 `syncCommands()` 回调。分派逻辑、用法文本、Tab 补全（含候选文件）全部在这里，
 * 避免两份实现漂移——Folia 侧此前**完全没有** `/yeow`，`reload` / `unload` 探针因此全灭。
 *
 * <p>线程模型：调用方决定执行线程（Paper 主线程 / Folia 全局或区域线程）。卸载、重载等操作本身
 * 允许跨线程调用（{@link PlatformHost#onGameThreadAndWait} 负责回到游戏线程）。
 */
public final class AdminCommand {

    private static final Logger LOG = Logger.getLogger("Yeow");

    /** 命令发送者视图（平台无关：权限 + 输出）。 */
    public interface Sender {
        boolean hasPermission(String node);

        void sendMessage(String msg);
    }

    private final RuntimeCore core;
    private final File dataFolder;
    private final Runnable syncCommands;

    /**
     * @param dataFolder  运行时数据目录（`plugins/Yeow`）——update/uninstall 的备份与包文件都在这里
     * @param syncCommands 注册/注销插件命令后同步建议树（平台实现；可为空操作）
     */
    public AdminCommand(RuntimeCore core, File dataFolder, Runnable syncCommands) {
        this.core = core;
        this.dataFolder = dataFolder;
        this.syncCommands = syncCommands != null ? syncCommands : () -> { };
    }

    /** 用法文本（`/yeow` 无参或未知子命令时输出）。 */
    public static String usage() {
        return "Usage: /yeow load <path|url|name> | /yeow install <url> | /yeow update <url> | "
            + "/yeow unload <plugin|all> | /yeow uninstall <plugin> | /yeow reload <plugin|all> [path|url] | "
            + "/yeow profile | /yeow track <plugin> <seconds>";
    }

    /** 执行一条 `/yeow` 命令（`a` 为参数，不含命令名本身）。 */
    public boolean execute(Sender s, String[] a) {
        if (a == null || a.length == 0) {
            s.sendMessage(usage());
            return true;
        }
        switch (a[0]) {
            case "load" -> load(s, a);
            case "install" -> install(s, a);
            case "update" -> update(s, a);
            case "unload" -> unload(s, a);
            case "uninstall" -> uninstall(s, a);
            case "reload" -> reload(s, a);
            case "profile" -> profile(s);
            case "track" -> track(s, a);
            default -> s.sendMessage(usage());
        }
        return true;
    }

    /** 管理类子命令统一要求 `yeow.admin`（`profile` / `track` 用 `yeow.profile`）。 */
    private boolean deniedForAdmin(Sender s) {
        if (s.hasPermission("yeow.admin")) return false;
        s.sendMessage("No permission.");
        return true;
    }

    // ── 子命令 ─────────────────────────────────────────────────────

    private void load(Sender s, String[] a) {
        if (deniedForAdmin(s)) return;
        if (a.length < 2) {
            s.sendMessage("Usage: /yeow load <path|url|name>");
            return;
        }
        // URL 下载进缓存目录，**永不持久化**
        if (isUrl(a[1])) {
            var cache = core.downloadPluginZip(a[1]);
            if (cache == null) {
                s.sendMessage("Download failed: " + a[1]);
                return;
            }
            if (core.registerPlugin(cache.getAbsolutePath(), true)) {
                s.sendMessage("Loaded (temporary): " + a[1]);
            } else {
                s.sendMessage("Load failed (duplicate or invalid package): " + a[1]);
                cache.delete();
            }
            return;
        }
        // 路径 → plugins/Yeow 相对路径 → plugins/Yeow/<name>-<version>.yeow.zip（大小写不敏感）
        var f = RuntimeCore.resolveLoadTarget(a[1], dataFolder);
        if (f == null) {
            s.sendMessage("File not found: " + a[1] + " (also searched plugins/Yeow/" + a[1]
                + " and plugins/Yeow/" + a[1] + "-<version>.yeow.zip)");
            return;
        }
        if (core.registerPlugin(f.getAbsolutePath(), true)) s.sendMessage("Loaded: " + f.getAbsolutePath());
        else s.sendMessage("Load failed (duplicate or invalid package): " + f.getAbsolutePath());
    }

    private void install(Sender s, String[] a) {
        if (deniedForAdmin(s)) return;
        if (a.length < 2 || !isUrl(a[1])) {
            s.sendMessage("Usage: /yeow install <url>");
            return;
        }
        var cache = core.downloadPluginZip(a[1]);
        if (cache == null) {
            s.sendMessage("Download failed: " + a[1]);
            return;
        }
        // 以标准 <name>-<version>.yeow.zip 持久化到 plugins/Yeow/（下次启动自动加载），并立刻加载
        var dest = core.savePluginPackage(cache);
        cache.delete();
        if (dest == null) {
            s.sendMessage("Install failed (invalid package): " + a[1]);
            return;
        }
        if (core.registerPlugin(dest.getAbsolutePath(), true)) s.sendMessage("Installed: " + dest.getAbsolutePath());
        else s.sendMessage("Install failed (duplicate or invalid package): " + dest.getAbsolutePath());
    }

    private void update(Sender s, String[] a) {
        if (deniedForAdmin(s)) return;
        if (a.length < 2 || !isUrl(a[1])) {
            s.sendMessage("Usage: /yeow update <url>");
            return;
        }
        var cache = core.downloadPluginZip(a[1]);
        if (cache == null) {
            s.sendMessage("Download failed: " + a[1]);
            return;
        }
        var info = core.readPackageInfo(cache);
        if (info == null) {
            s.sendMessage("Update failed (invalid package): " + a[1]);
            cache.delete();
            return;
        }
        var old = core.findExistingPackage(info[0]);
        if (old == null) {
            s.sendMessage("No existing package found for '" + info[0] + "' - use /yeow install <url>");
            cache.delete();
            return;
        }
        // 旧版本移入 Yeow/.backup
        var backupDir = new File(dataFolder, ".backup");
        backupDir.mkdirs();
        var backup = new File(backupDir, old.getName() + "." + System.currentTimeMillis() + ".bak");
        try {
            java.nio.file.Files.move(old.toPath(), backup.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        } catch (Exception e) {
            s.sendMessage("Update failed (backup error): " + e.getMessage());
            cache.delete();
            return;
        }
        LOG.info("Backed up old package: " + old.getName() + " → " + backup.getAbsolutePath());
        // 写入新版本
        var dest = new File(dataFolder, info[0] + "-" + info[1] + ".yeow.zip");
        try {
            java.nio.file.Files.copy(cache.toPath(), dest.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        } catch (Exception e) {
            s.sendMessage("Update failed (write error): " + e.getMessage());
            cache.delete();
            return;
        }
        cache.delete();
        if (core.getPlugin(info[0]) != null) {
            // 插件在跑：先卸载再从新包加载
            core.unloadPlugin(info[0]);
            core.registerPlugin(dest.getAbsolutePath(), true);
            syncCommands.run();
            s.sendMessage("Updated + reloaded: " + dest.getAbsolutePath() + " (old → " + backup.getAbsolutePath() + ")");
        } else {
            s.sendMessage("Updated: " + dest.getAbsolutePath() + " (old → " + backup.getAbsolutePath() + ")");
        }
    }

    private void unload(Sender s, String[] a) {
        if (deniedForAdmin(s)) return;
        if (a.length < 2) {
            s.sendMessage("Usage: /yeow unload <plugin|all>");
            return;
        }
        if ("all".equals(a[1])) {
            for (var n : core.realPluginNames()) core.unloadPlugin(n);
            s.sendMessage("All plugins unloaded");
        } else if (core.unloadPlugin(a[1])) {
            s.sendMessage("Unloaded: " + a[1]);
        } else {
            s.sendMessage("Plugin not loaded: " + a[1]);
        }
    }

    private void uninstall(Sender s, String[] a) {
        if (deniedForAdmin(s)) return;
        if (a.length < 2) {
            s.sendMessage("Usage: /yeow uninstall <plugin>");
            return;
        }
        var name = a[1];
        var pkg = core.findExistingPackage(name);
        if (pkg == null && core.getPlugin(name) == null) {
            s.sendMessage("Plugin not loaded and no package found: " + name);
            return;
        }
        if (core.getPlugin(name) != null) core.unloadPlugin(name);
        if (pkg == null) {
            s.sendMessage("Unloaded: " + name + " - no .yeow.zip found in plugins/Yeow");
            return;
        }
        // 插件本体 + 数据目录一并迁移到 .backup/<时间戳>/（失败则放弃并报告）
        var ts = new java.text.SimpleDateFormat("yyyy-MM-dd_HH-mm-ss").format(new java.util.Date());
        var backupDir = new File(new File(dataFolder, ".backup"), ts);
        if (!backupDir.mkdirs()) {
            s.sendMessage("Uninstall failed: cannot create backup directory " + backupDir.getAbsolutePath());
            return;
        }
        var failed = new ArrayList<String>();
        try {
            java.nio.file.Files.move(pkg.toPath(), new File(backupDir, pkg.getName()).toPath(),
                java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        } catch (Exception e) {
            failed.add("package: " + e.getMessage());
        }
        var dataDir = new File("plugins", name);
        if (dataDir.exists()) {
            try {
                java.nio.file.Files.move(dataDir.toPath(), new File(backupDir, name).toPath(),
                    java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            } catch (Exception e) {
                failed.add("data directory: " + e.getMessage());
            }
        }
        if (!failed.isEmpty()) {
            s.sendMessage("Uninstall failed (files may be locked): " + String.join("; ", failed)
                + " - check " + backupDir.getAbsolutePath());
            return;
        }
        s.sendMessage("Uninstalled: " + name + " (package + data → .backup/" + ts + "/)");
    }

    private void reload(Sender s, String[] a) {
        if (deniedForAdmin(s)) return;
        if (a.length < 2) {
            s.sendMessage("Usage: /yeow reload <plugin|all> [path]");
            return;
        }
        if ("all".equals(a[1])) {
            var names = core.realPluginNames();
            for (var n : names) core.reloadPlugin(n, null);
            s.sendMessage("Reloaded " + names.size() + " plugins");
        } else {
            var path = a.length >= 3 ? a[2] : null;
            if (core.reloadPlugin(a[1], path)) s.sendMessage("Reloaded: " + a[1]);
            else s.sendMessage("Reload failed: plugin not loaded or bad source - " + a[1]);
        }
    }

    private void profile(Sender s) {
        if (!s.hasPermission("yeow.profile")) {
            s.sendMessage("No permission.");
            return;
        }
        if (core.profiler() != null) core.profiler().handleProfile(s::sendMessage);
        else s.sendMessage("Profiler is disabled.");
    }

    private void track(Sender s, String[] a) {
        if (!s.hasPermission("yeow.profile")) {
            s.sendMessage("No permission.");
            return;
        }
        if (core.profiler() == null) {
            s.sendMessage("Profiler is disabled.");
            return;
        }
        if (a.length < 3) {
            s.sendMessage("Usage: /yeow track <plugin> <seconds>");
            return;
        }
        try {
            core.profiler().handleTrack(s::sendMessage, a[1], Integer.parseInt(a[2]));
        } catch (NumberFormatException e) {
            s.sendMessage("Invalid seconds: " + a[2]);
        }
    }

    // ── Tab 补全 ───────────────────────────────────────────────────

    public List<String> complete(Sender s, String[] a) {
        var out = new ArrayList<String>();
        if (a == null || a.length <= 1) {
            out.add("load");
            out.add("install");
            out.add("update");
            out.add("unload");
            out.add("uninstall");
            out.add("reload");
            out.add("profile");
            out.add("track");
        } else if (a.length == 2) {
            switch (a[0]) {
                case "unload", "reload" -> {
                    out.add("all");
                    out.addAll(core.realPluginNames());
                }
                case "uninstall" -> out.addAll(core.realPluginNames());
                case "load" -> out.addAll(pluginFileCandidates());
                case "track" -> out.addAll(core.realPluginNames());
                default -> { }
            }
        } else if (a.length == 3 && "reload".equals(a[0])) {
            out.addAll(pluginFileCandidates());
        }
        var prefix = a == null || a.length == 0 ? "" : a[a.length - 1];
        return out.stream().filter(x -> x.startsWith(prefix)).toList();
    }

    /** `load` / `reload` 的候选：数据目录里的 .yeow.zip 与 plugins/ 下的 .jar。 */
    private List<String> pluginFileCandidates() {
        var out = new ArrayList<String>();
        if (dataFolder != null && dataFolder.exists()) {
            var files = dataFolder.listFiles((d, n) -> n.endsWith(".yeow.zip"));
            if (files != null) for (var f : files) out.add("plugins/Yeow/" + f.getName());
        }
        var pluginsDir = new File("plugins");
        if (pluginsDir.exists()) {
            var files = pluginsDir.listFiles((d, n) -> n.endsWith(".jar"));
            if (files != null) for (var f : files) out.add("plugins/" + f.getName());
        }
        return out;
    }

    private static boolean isUrl(String s) {
        return s != null && (s.startsWith("http://") || s.startsWith("https://"));
    }
}
