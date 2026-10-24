package yeow.neoforge.v26;

import net.minecraft.world.item.Item;
import net.minecraft.world.item.crafting.display.SlotDisplay;

/**
 * 26.3 的配方结果分叉：`ItemSlotDisplay#item()` / `ItemStackTemplate#item()` 返回 `Holder<Item>`。
 */
final class RecipeHooks {
    private RecipeHooks() {}

    static boolean resultMatches(SlotDisplay display, Item item) {
        if (display instanceof SlotDisplay.ItemSlotDisplay d) return d.item().value() == item;
        if (display instanceof SlotDisplay.ItemStackSlotDisplay d) return d.stack().item().value() == item;
        return false;
    }
}
