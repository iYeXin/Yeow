package yeow.paper;

import com.google.gson.JsonObject;
import org.junit.jupiter.api.Test;
import yeow.TaskScheduler;

import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 插件卸载时的池清理语义：**同步与异步**提交方都必须收到错误。
 *
 * <p>异步任务若被静默丢弃，插件侧 `post()` 的 Promise 永远不会 settle——
 * yeow-api 没有客户端超时，插件表现为永久悬挂（且无法再被通知）。
 */
class PaperSchedulerPurgeTest {

    private static PaperScheduler.PendingTask sync(String plugin, String type, CompletableFuture<Object> future) {
        return new PaperScheduler.PendingTask(0L, type, new JsonObject(), future, null, TaskScheduler.Priority.NORMAL, plugin);
    }

    private static PaperScheduler.PendingTask async(String plugin, String type, Consumer<Object> callback) {
        return new PaperScheduler.PendingTask(0L, type, new JsonObject(), null, callback, TaskScheduler.Priority.NORMAL, plugin);
    }

    @Test
    void purgeReleasesSyncAndAsyncSubmitters() {
        var pool = new ConcurrentLinkedQueue<PaperScheduler.PendingTask>();
        var syncFuture = new CompletableFuture<Object>();
        var asyncResult = new AtomicReference<Object>();
        var otherFuture = new CompletableFuture<Object>();

        pool.add(sync("alpha", "player.get", syncFuture));
        pool.add(async("alpha", "world.setBlock", asyncResult::set));
        pool.add(sync("beta", "player.get", otherFuture));

        PaperScheduler.purgePool(pool, "alpha");

        assertTrue(syncFuture.isDone(), "sync caller released");
        assertTrue(syncFuture.join() instanceof Map<?, ?> m && "plugin unloaded".equals(m.get("err")),
                "sync caller got err, was " + syncFuture.join());
        Object asyncGot = asyncResult.get();
        assertTrue(asyncGot instanceof Map<?, ?> am && "plugin unloaded".equals(am.get("err")),
                "async caller notified with err, was " + asyncGot);

        assertEquals(1, pool.size(), "other plugin's task untouched");
        assertTrue(!otherFuture.isDone(), "other plugin's caller untouched");
        assertEquals("beta", pool.peek().pluginName(), "remaining task belongs to beta");
    }
}
