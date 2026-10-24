package yeow.neoforge.v26;

import net.minecraft.world.item.Item;
import net.minecraft.world.item.crafting.display.SlotDisplay;

/**
 * 配方结果的**版本分叉点**：26.1 / 26.2 的 `SlotDisplay.ItemSlotDisplay#item()` 与
 * `ItemStackTemplate#item()` 直接返回 `Item`；26.3 改成 `Holder<Item>`（见版本目录同名覆盖）。
 */
final class RecipeHooks {
    private RecipeHooks() {}

    static boolean resultMatches(SlotDisplay display, Item item) {
        if (display instanceof SlotDisplay.ItemSlotDisplay d) return d.item() == item;
        if (display instanceof SlotDisplay.ItemStackSlotDisplay d) return d.stack().item() == item;
        return false;
    }
}
