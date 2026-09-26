package yeow.folia;

import com.google.gson.JsonObject;
import org.junit.jupiter.api.Test;
import yeow.TaskScheduler;

import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Folia 侧与 Paper 同语义：插件卸载时**同步与异步**提交方都必须收到错误，
 * 异步任务被静默丢弃会让插件侧 `post()` 的 Promise 永久悬挂。
 */
class FoliaSchedulerPurgeTest {

    private static FoliaScheduler.PendingTask sync(String plugin, String type, CompletableFuture<Object> future) {
        return new FoliaScheduler.PendingTask(1L, type, new JsonObject(), future, null,
                TaskScheduler.Priority.NORMAL, plugin, System.nanoTime());
    }

    private static FoliaScheduler.PendingTask async(String plugin, String type, Consumer<Object> callback) {
        return new FoliaScheduler.PendingTask(1L, type, new JsonObject(), null, callback,
                TaskScheduler.Priority.NORMAL, plugin, System.nanoTime());
    }

    @Test
    void purgeReleasesSyncAndAsyncSubmitters() {
        var pool = new ConcurrentLinkedQueue<FoliaScheduler.PendingTask>();
        var syncFuture = new CompletableFuture<Object>();
        var asyncResult = new AtomicReference<Object>();
        var otherFuture = new CompletableFuture<Object>();

        pool.add(sync("alpha", "player.get", syncFuture));
        pool.add(async("alpha", "world.setBlock", asyncResult::set));
        pool.add(sync("beta", "player.get", otherFuture));

        pool.removeIf(t -> FoliaScheduler.purge(t, "alpha"));

        assertTrue(syncFuture.isDone(), "sync caller released");
        assertTrue(syncFuture.join() instanceof Map<?, ?> m && "plugin unloaded".equals(m.get("err")),
                "sync caller got err, was " + syncFuture.join());
        Object asyncGot = asyncResult.get();
        assertTrue(asyncGot instanceof Map<?, ?> am && "plugin unloaded".equals(am.get("err")),
                "async caller notified with err, was " + asyncGot);

        assertEquals(1, pool.size(), "other plugin's task untouched");
        assertFalse(otherFuture.isDone(), "other plugin's caller untouched");
        assertEquals("beta", pool.peek().pluginName(), "remaining task belongs to beta");
    }
}
