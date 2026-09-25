package yeow.channel;

import com.google.gson.Gson;
import java.util.LinkedHashMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

public class SyncCallbackHelper {
    static final ConcurrentHashMap<String, Pending> pending = new ConcurrentHashMap<>();
    static final Gson gson = new Gson();

    /**
     * Java→JS 回调消息（对象结果；由 JS 线程序列化）。
     * 空值安全：任务结果与服务响应可能合法为 null（如离线玩家的 Player.get）。
     */
    public static DownMessage cbMessageObject(String cbId, Object result) {
        return DownMessage.cb(cbId, result);
    }

    /**
     * Java→JS 回调消息（结果已是序列化 JSON 字符串，直接透传，不再解析/重序列化）。
     * {@code resultJson} 必须是合法 JSON，或 null 表示 JSON null。
     */
    public static DownMessage cbMessageRaw(String cbId, String resultJson) {
        return DownMessage.cbRaw(cbId, resultJson);
    }

    public static class Pending {
        final CountDownLatch latch = new CountDownLatch(1);
        final Runnable onComplete;
        volatile Object result;

        Pending() { this.onComplete = null; }
        Pending(Runnable onComplete) { this.onComplete = onComplete; }

        public boolean isDone() { return latch.getCount() == 0; }
        public Object getResult() { return result; }
    }

    public static Pending register(String id) {
        var p = new Pending();
        pending.put(id, p);
        return p;
    }

    public static Pending register(String id, Runnable onComplete) {
        var p = new Pending(onComplete);
        pending.put(id, p);
        return p;
    }

    /**
     * 完成一个等待中的回调。**不移除 pending**--等待方（dispatch / tabComplete）
     * 需要在本方法之后通过 {@link #waitFor} 读取结果；清理（remove）由等待方负责，
     * 否则 waitFor 在完成后再查询会因 pend 已被移除而拿不到结果（误判超时/丢失 mods）。
     * 重复 complete 幂等：result 覆盖、latch.countDown 与 onComplete 重复调用无副作用。
     */
    public static void complete(String id, Object result) {
        var p = pending.get(id);
        if (p != null) { p.result = result; p.latch.countDown(); if (p.onComplete != null) p.onComplete.run(); }
    }

    public static Object waitFor(String id, long timeoutMs) {
        var p = pending.get(id);
        if (p == null) return null;
        try { p.latch.await(timeoutMs, TimeUnit.MILLISECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        return p.result;
    }

    public static void remove(String id) {
        pending.remove(id);
    }
}
