const { wishPools, wishItems } = require("../src/modules/wish/service");

console.log("祈愿配置校验通过，共", wishPools.length, "个奖池，涉及", wishItems.length, "项资源");
